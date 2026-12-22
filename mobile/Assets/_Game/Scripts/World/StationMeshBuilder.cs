// StationMeshBuilder — C# port of the web ModelBuilder (web/src/game/world/modelBuilder.js) together with the
// Three.js primitive geometries the station and landmark builders use (BoxGeometry, CylinderGeometry,
// ConeGeometry, SphereGeometry, CircleGeometry, PlaneGeometry and the triangular ExtrudeGeometry of
// prism()/sweepX()). Vertices, normals, UVs and triangles are generated exactly as Three.js r150+ does, in the
// web's own station-local frame:
//
//     x = along the track (direction of travel), y = up, z = to the RIGHT of the line (web lat = -z)
//
// which is right-handed with counter-clockwise front faces. Nothing here knows about Unity's frame:
// StationBuilder / Landmarks convert when they make the Mesh (swap x and z, reverse the winding).
//
// Pure code (no scene, no Mesh): every shape is also listed in `shapes` (type, material key, colour, bounding
// box, vertex count as Three.js' non-indexed count) so StationWorldTests can compare the port with the web.

using System;
using System.Collections.Generic;
using UnityEngine;

namespace BharatRailSim.World
{
    /// <summary>One shape added to a StationMeshBuilder (what the web's ModelBuilder.add received, after its transform).</summary>
    public sealed class StationShape
    {
        public string type;   // Three.js geometry type: BoxGeometry, CylinderGeometry, ...
        public string mat;    // material key: body, platform, roof, lamp, facade, signs
        public int color;     // 0xRRGGBB (sRGB)
        public int verts;     // triangles * 3 (Three.js non-indexed vertex count)
        public Vector3 min, max;
    }

    /// <summary>What stands on the platform floors (web recordFloor): for the crowds of a later phase.</summary>
    public sealed class StationFloor
    {
        public readonly List<Block> blocks = new List<Block>(); // x0, x1, z0, z1 (station-local)
        public readonly List<Spot> seats = new List<Spot>();  // x, z
        public readonly List<Spot> stalls = new List<Spot>(); // x, z
        /// <summary>ST2: people sitting on the floor (or on their trunk) with their luggage.</summary>
        public readonly List<Squat> squats = new List<Squat>();

        /// <summary>Doubles, as on the web: a walker's lane is chosen by comparing exact lengths.</summary>
        public struct Block { public double x, y, z, w; public Block(double x0, double x1, double z0, double z1) { x = x0; y = x1; z = z0; w = z1; } }
        public struct Spot { public double x, y; public Spot(double x, double z) { this.x = x; y = z; } }
        public struct Squat { public double x, z; public int side; public bool onLuggage; }
    }

    public sealed class StationMeshBuilder
    {
        public sealed class Group
        {
            public string key;
            public readonly List<Vector3> positions = new List<Vector3>();
            public readonly List<Vector3> normals = new List<Vector3>();
            public readonly List<Vector2> uvs = new List<Vector2>();
            public readonly List<int> colors = new List<int>();   // per vertex, 0xRRGGBB
            public readonly List<int> triangles = new List<int>(); // counter-clockwise (web winding)
        }

        public readonly List<Group> groups = new List<Group>();
        public readonly List<StationShape> shapes = new List<StationShape>();
        /// <summary>Set to record the platform floor plan (web recordFloor); null = not recorded.</summary>
        public StationFloor floor;
        /// <summary>Platform top used by the floor plan test (web PLATFORM_TOP).</summary>
        public double floorTop;
        /// <summary>Keep the shape list (tests). Off saves a little memory at runtime.</summary>
        public bool recordShapes = true;

        // optional outer matrix, applied last (web `matrix` option; landmarks): rotation about Y, uniform scale, translation
        private bool hasOuter;
        private double oc, os, oScale, otx, oty, otz;

        // current shape: T * R(euler XYZ) * S
        private Group cur;
        private int start;
        private StationShape shape;
        private double r00, r01, r02, r10, r11, r12, r20, r21, r22, sx = 1, sy = 1, sz = 1, tx, ty, tz;
        private int color;
        private Vector3 bbMin, bbMax;
        private int triCount;

        /// <summary>Web `matrix` option: compose(position, rotation about +Y by yaw, uniform scale).</summary>
        public void SetOuter(double x, double y, double z, double yaw, double scale)
        {
            hasOuter = true;
            oc = Math.Cos(yaw); os = Math.Sin(yaw); oScale = scale; otx = x; oty = y; otz = z;
        }

        public void ClearOuter() { hasOuter = false; }

        public Group GetGroup(string key)
        {
            for (int i = 0; i < groups.Count; i++) if (groups[i].key == key) return groups[i];
            var g = new Group { key = key };
            groups.Add(g);
            return g;
        }

        public Group FindGroup(string key)
        {
            for (int i = 0; i < groups.Count; i++) if (groups[i].key == key) return groups[i];
            return null;
        }

        public int TriangleCount
        {
            get { int n = 0; foreach (var g in groups) n += g.triangles.Count / 3; return n; }
        }

        // ------------------------------------------------------------------ low level

        private void Begin(string type, string mat, int col,
            double px, double py, double pz, double rx, double ry, double rz, double scx = 1, double scy = 1, double scz = 1)
        {
            cur = GetGroup(mat ?? "body");
            start = cur.positions.Count;
            color = col;
            // THREE.Matrix4.makeRotationFromEuler, order 'XYZ'
            double a = Math.Cos(rx), b = Math.Sin(rx), c = Math.Cos(ry), d = Math.Sin(ry), e = Math.Cos(rz), f = Math.Sin(rz);
            r00 = c * e; r01 = -c * f; r02 = d;
            r10 = a * f + b * e * d; r11 = a * e - b * f * d; r12 = -b * c;
            r20 = b * f - a * e * d; r21 = b * e + a * f * d; r22 = a * c;
            sx = scx; sy = scy; sz = scz; tx = px; ty = py; tz = pz;
            bbMin = new Vector3(float.PositiveInfinity, float.PositiveInfinity, float.PositiveInfinity);
            bbMax = new Vector3(float.NegativeInfinity, float.NegativeInfinity, float.NegativeInfinity);
            triCount = 0;
            shape = recordShapes ? new StationShape { type = type, mat = cur.key, color = col } : null;
        }

        /// <summary>Adds a vertex (shape-local position and normal); returns its index within the shape.</summary>
        private int V(double x, double y, double z, double nx, double ny, double nz, double u, double v)
        {
            x *= sx; y *= sy; z *= sz;
            double wx = r00 * x + r01 * y + r02 * z + tx;
            double wy = r10 * x + r11 * y + r12 * z + ty;
            double wz = r20 * x + r21 * y + r22 * z + tz;
            // normal: R * (n / s)
            nx /= sx; ny /= sy; nz /= sz;
            double mx = r00 * nx + r01 * ny + r02 * nz;
            double my = r10 * nx + r11 * ny + r12 * nz;
            double mz = r20 * nx + r21 * ny + r22 * nz;
            if (hasOuter)
            {
                // THREE: rotation about +Y by yaw: x' = c x + s z, z' = -s x + c z
                double qx = (oc * wx + os * wz) * oScale + otx;
                double qy = wy * oScale + oty;
                double qz = (-os * wx + oc * wz) * oScale + otz;
                wx = qx; wy = qy; wz = qz;
                double kx = oc * mx + os * mz, kz = -os * mx + oc * mz;
                mx = kx; mz = kz;
            }
            double len = Math.Sqrt(mx * mx + my * my + mz * mz);
            if (len > 1e-12) { mx /= len; my /= len; mz /= len; }
            var p = new Vector3((float)wx, (float)wy, (float)wz);
            cur.positions.Add(p);
            cur.normals.Add(new Vector3((float)mx, (float)my, (float)mz));
            cur.uvs.Add(new Vector2((float)u, (float)v));
            cur.colors.Add(color);
            if (p.x < bbMin.x) bbMin.x = p.x;
            if (p.y < bbMin.y) bbMin.y = p.y;
            if (p.z < bbMin.z) bbMin.z = p.z;
            if (p.x > bbMax.x) bbMax.x = p.x;
            if (p.y > bbMax.y) bbMax.y = p.y;
            if (p.z > bbMax.z) bbMax.z = p.z;
            return cur.positions.Count - 1 - start;
        }

        private void T(int a, int b, int c)
        {
            cur.triangles.Add(start + a);
            cur.triangles.Add(start + b);
            cur.triangles.Add(start + c);
            triCount++;
        }

        private void End()
        {
            if (shape == null) return;
            shape.verts = triCount * 3;
            shape.min = bbMin;
            shape.max = bbMax;
            shapes.Add(shape);
            shape = null;
        }

        // ------------------------------------------------------------------ Three.js geometries

        // THREE.BoxGeometry buildPlane (1 x 1 segments)
        private void BoxPlane(int u, int v, int w, int udir, int vdir, double width, double height, double depth, double tile)
        {
            double wh = width / 2, hh = height / 2, dh = depth / 2;
            int first = -1;
            var p = new double[3];
            var n = new double[3];
            for (int iy = 0; iy < 2; iy++)
            {
                for (int ix = 0; ix < 2; ix++)
                {
                    p[u] = (ix * width - wh) * udir;
                    p[v] = (iy * height - hh) * vdir;
                    p[w] = dh;
                    n[u] = 0; n[v] = 0; n[w] = depth > 0 ? 1 : -1;
                    double uu = ix, vv = 1 - iy;
                    if (tile > 0) { uu = uu * width / tile; vv = vv * height / tile; } // modelBuilder.js scaleBoxUVs
                    int i = V(p[0], p[1], p[2], n[0], n[1], n[2], uu, vv);
                    if (first < 0) first = i;
                }
            }
            T(first, first + 2, first + 1);
            T(first + 2, first + 3, first + 1);
        }

        private void BoxGeo(double w, double h, double d, double tile)
        {
            BoxPlane(2, 1, 0, -1, -1, d, h, w, tile);  // +x
            BoxPlane(2, 1, 0, 1, -1, d, h, -w, tile);  // -x
            BoxPlane(0, 2, 1, 1, 1, w, d, h, tile);    // +y
            BoxPlane(0, 2, 1, 1, -1, w, d, -h, tile);  // -y
            BoxPlane(0, 1, 2, 1, -1, w, h, d, tile);   // +z
            BoxPlane(0, 1, 2, -1, -1, w, h, -d, tile); // -z
        }

        // THREE.CylinderGeometry(radiusTop, radiusBottom, height, radialSegments, 1, false, thetaStart, thetaLength)
        private void CylinderGeo(double rt, double rb, double height, int rs, double thetaStart, double thetaLength)
        {
            double half = height / 2;
            double slope = (rb - rt) / height;
            int baseIndex = -1;
            for (int y = 0; y <= 1; y++)
            {
                double radius = y * (rb - rt) + rt;
                for (int x = 0; x <= rs; x++)
                {
                    double u = (double)x / rs;
                    double theta = u * thetaLength + thetaStart;
                    double st = Math.Sin(theta), ct = Math.Cos(theta);
                    int i = V(radius * st, -y * height + half, radius * ct, st, slope, ct, u, 1 - y);
                    if (baseIndex < 0) baseIndex = i;
                }
            }
            for (int x = 0; x < rs; x++)
            {
                int a = baseIndex + x, b = baseIndex + (rs + 1) + x, c = b + 1, d = a + 1;
                if (rt > 0) T(a, b, d);
                if (rb > 0) T(b, c, d);
            }
            if (rt > 0) Cap(true, rt, half, rs, thetaStart, thetaLength);
            if (rb > 0) Cap(false, rb, half, rs, thetaStart, thetaLength);
        }

        private void Cap(bool top, double radius, double half, int rs, double thetaStart, double thetaLength)
        {
            int sign = top ? 1 : -1;
            int centreStart = -1;
            for (int x = 1; x <= rs; x++)
            {
                int i = V(0, half * sign, 0, 0, sign, 0, 0.5, 0.5);
                if (centreStart < 0) centreStart = i;
            }
            int ringStart = -1;
            for (int x = 0; x <= rs; x++)
            {
                double theta = (double)x / rs * thetaLength + thetaStart;
                double ct = Math.Cos(theta), st = Math.Sin(theta);
                int i = V(radius * st, half * sign, radius * ct, 0, sign, 0, ct * 0.5 + 0.5, st * 0.5 * sign + 0.5);
                if (ringStart < 0) ringStart = i;
            }
            for (int x = 0; x < rs; x++)
            {
                int c = centreStart + x, i = ringStart + x;
                if (top) T(i, i + 1, c);
                else T(i + 1, i, c);
            }
        }

        // THREE.SphereGeometry(radius, widthSegments, heightSegments, 0, 2π, thetaStart, thetaLength)
        private void SphereGeo(double radius, int ws, int hs, double thetaStart, double thetaLength)
        {
            double thetaEnd = Math.Min(thetaStart + thetaLength, Math.PI);
            int first = -1;
            for (int iy = 0; iy <= hs; iy++)
            {
                double v = (double)iy / hs;
                double th = thetaStart + v * thetaLength;
                for (int ix = 0; ix <= ws; ix++)
                {
                    double u = (double)ix / ws;
                    double ph = u * Math.PI * 2;
                    double x = -radius * Math.Cos(ph) * Math.Sin(th);
                    double y = radius * Math.Cos(th);
                    double z = radius * Math.Sin(ph) * Math.Sin(th);
                    double nl = Math.Sqrt(x * x + y * y + z * z);
                    double nx = nl > 1e-12 ? x / nl : 0, ny = nl > 1e-12 ? y / nl : 1, nz = nl > 1e-12 ? z / nl : 0;
                    int i = V(x, y, z, nx, ny, nz, u, 1 - v);
                    if (first < 0) first = i;
                }
            }
            for (int iy = 0; iy < hs; iy++)
            {
                for (int ix = 0; ix < ws; ix++)
                {
                    int a = first + iy * (ws + 1) + ix + 1;
                    int b = first + iy * (ws + 1) + ix;
                    int c = first + (iy + 1) * (ws + 1) + ix;
                    int d = first + (iy + 1) * (ws + 1) + ix + 1;
                    if (iy != 0 || thetaStart > 0) T(a, b, d);
                    if (iy != hs - 1 || thetaEnd < Math.PI) T(b, c, d);
                }
            }
        }

        // ------------------------------------------------------------------ ModelBuilder API

        /// <summary>Web b.box([x0,x1],[y0,y1],[z0,z1], colour, {mat, uvScale}).</summary>
        public void Box(double x0, double x1, double y0, double y1, double z0, double z1, int col, string mat = "body", double uvScale = 0)
        {
            if (floor != null && y0 <= floorTop + 0.06 && y1 >= floorTop + 0.3) floor.blocks.Add(new StationFloor.Block(x0, x1, z0, z1));
            Begin("BoxGeometry", mat, col, (x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2, 0, 0, 0);
            BoxGeo(x1 - x0, y1 - y0, z1 - z0, uvScale);
            End();
        }

        /// <summary>Web b.add(new THREE.BoxGeometry(w, h, d), {position, rotation}).</summary>
        public void RotBox(double w, double h, double d, double px, double py, double pz, double rx, double ry, double rz, int col, string mat = "body")
        {
            Begin("BoxGeometry", mat, col, px, py, pz, rx, ry, rz);
            BoxGeo(w, h, d, 0);
            End();
        }

        /// <summary>Web b.cylinder({radius, radiusBottom, length, axis, position, color, segments}). axis: 'x', 'y' or 'z'.</summary>
        public void Cyl(double radius, double length, double px, double py, double pz, int col, int segments = 12, char axis = 'y',
            double radiusBottom = -1, double radiusTop = -1, string mat = "body")
        {
            double rt = radiusTop >= 0 ? radiusTop : radius;
            double rb = radiusBottom >= 0 ? radiusBottom : radius;
            Begin("CylinderGeometry", mat, col, px, py, pz, axis == 'z' ? Math.PI / 2 : 0, 0, axis == 'x' ? Math.PI / 2 : 0);
            CylinderGeo(rt, rb, length, segments, 0, Math.PI * 2);
            End();
        }

        /// <summary>Web b.add(new THREE.CylinderGeometry(rt, rb, h, seg, 1, false, thetaStart, thetaLength), {position, rotation}).</summary>
        public void CylArc(double rt, double rb, double height, int segments, double thetaStart, double thetaLength,
            double px, double py, double pz, double rx, double ry, double rz, int col, string mat = "body")
        {
            Begin("CylinderGeometry", mat, col, px, py, pz, rx, ry, rz);
            CylinderGeo(rt, rb, height, segments, thetaStart, thetaLength);
            End();
        }

        /// <summary>Web b.add(new THREE.CylinderGeometry(rt, rb, h, seg).rotateZ(π/2), {position, scale: [1, scaleY, 1]}).</summary>
        public void CylLying(double rt, double rb, double height, int segments, double px, double py, double pz, double scaleY, int col)
        {
            Begin("CylinderGeometry", "body", col, px, py, pz, 0, 0, Math.PI / 2, scaleY, 1, 1);
            CylinderGeo(rt, rb, height, segments, 0, Math.PI * 2);
            End();
        }

        /// <summary>Web b.add(new THREE.ConeGeometry(r, h, seg), {position, rotation: [0, rotY, 0]}).</summary>
        public void Cone(double radius, double height, int segments, double px, double py, double pz, double rotY, int col, string mat = "body")
        {
            Begin("ConeGeometry", mat, col, px, py, pz, 0, rotY, 0);
            CylinderGeo(0, radius, height, segments, 0, Math.PI * 2);
            End();
        }

        /// <summary>Web b.add(new THREE.SphereGeometry(r, ws, hs, 0, 2π, thetaStart, thetaLength), {position, scale}).</summary>
        public void Sphere(double radius, int ws, int hs, double thetaStart, double thetaLength,
            double px, double py, double pz, int col, double scaleY = 1, double scaleX = 1, double scaleZ = 1, double rotY = 0)
        {
            Begin("SphereGeometry", "body", col, px, py, pz, 0, rotY, 0, scaleX, scaleY, scaleZ);
            SphereGeo(radius, ws, hs, thetaStart, thetaLength);
            End();
        }

        // a closed triangular prism between triangle (a0,b0,c0) and its copy (a1,b1,c1): what THREE.ExtrudeGeometry
        // makes of a 3-point shape (2 caps + 3 sides = 8 triangles, flat shaded)
        private void TriPrism(string mat, int col,
            double a0x, double a0y, double a0z, double b0x, double b0y, double b0z, double c0x, double c0y, double c0z,
            double ex, double ey, double ez)
        {
            Begin("ExtrudeGeometry", mat, col, 0, 0, 0, 0, 0, 0);
            double mx = (a0x + b0x + c0x) / 3 + ex / 2, my = (a0y + b0y + c0y) / 3 + ey / 2, mz = (a0z + b0z + c0z) / 3 + ez / 2;
            var p = new double[6, 3]
            {
                { a0x, a0y, a0z }, { b0x, b0y, b0z }, { c0x, c0y, c0z },
                { a0x + ex, a0y + ey, a0z + ez }, { b0x + ex, b0y + ey, b0z + ez }, { c0x + ex, c0y + ey, c0z + ez },
            };
            Face(p, mx, my, mz, 0, 1, 2, -1);
            Face(p, mx, my, mz, 3, 4, 5, -1);
            Face(p, mx, my, mz, 0, 1, 4, 3);
            Face(p, mx, my, mz, 1, 2, 5, 4);
            Face(p, mx, my, mz, 2, 0, 3, 5);
            End();
        }

        // flat face (triangle, or quad when d >= 0) wound so that it faces away from the solid's centre m
        private void Face(double[,] p, double mx, double my, double mz, int a, int b, int c, int d)
        {
            double ux = p[b, 0] - p[a, 0], uy = p[b, 1] - p[a, 1], uz = p[b, 2] - p[a, 2];
            double vx = p[c, 0] - p[a, 0], vy = p[c, 1] - p[a, 1], vz = p[c, 2] - p[a, 2];
            double nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
            double fx = (p[a, 0] + p[b, 0] + p[c, 0]) / 3 - mx, fy = (p[a, 1] + p[b, 1] + p[c, 1]) / 3 - my, fz = (p[a, 2] + p[b, 2] + p[c, 2]) / 3 - mz;
            bool flip = nx * fx + ny * fy + nz * fz < 0;
            if (flip) { nx = -nx; ny = -ny; nz = -nz; }
            int ia = V(p[a, 0], p[a, 1], p[a, 2], nx, ny, nz, 0, 0);
            int ib = V(p[b, 0], p[b, 1], p[b, 2], nx, ny, nz, 0, 0);
            int ic = V(p[c, 0], p[c, 1], p[c, 2], nx, ny, nz, 0, 0);
            if (flip) T(ia, ic, ib); else T(ia, ib, ic);
            if (d >= 0)
            {
                int id = V(p[d, 0], p[d, 1], p[d, 2], nx, ny, nz, 0, 0);
                if (flip) T(ia, id, ic); else T(ia, ic, id);
            }
        }

        /// <summary>Web b.prism([[ax,ay],[bx,by],[cx,cy]], z0, z1, colour): a triangle in X/Y extruded along Z.</summary>
        public void Prism(double ax, double ay, double bx, double by, double cx, double cy, double z0, double z1, int col, string mat = "body")
        {
            TriPrism(mat, col, ax, ay, z0, bx, by, z0, cx, cy, z0, 0, 0, z1 - z0);
        }

        /// <summary>Web b.sweepX([[az,ay],[bz,by],[cz,cy]], x0, x1, colour): a triangle in Z/Y extruded along X.</summary>
        public void SweepX(double az, double ay, double bz, double by, double cz, double cy, double x0, double x1, int col, string mat = "body")
        {
            TriPrism(mat, col, x0, ay, az, x0, by, bz, x0, cy, cz, x1 - x0, 0, 0);
        }

        /// <summary>
        /// Web addSign (stationSigns.js), one face: a w x h quad (THREE.PlaneGeometry) or a disc of diameter w
        /// (THREE.CircleGeometry, 32 segments; `discSegments` lets a caller draw it with fewer) at (px,py,pz), turned
        /// `rotY` about the vertical (0 = facing +z), its UVs pointing at the atlas rect [u0,u1] x [vBot,vTop].
        /// </summary>
        public void SignFace(bool disc, double w, double h, double px, double py, double pz, double rotY,
            double u0, double u1, double vBot, double vTop, int discSegments = 32, string mat = "signs")
        {
            if (disc)
            {
                Begin("CircleGeometry", mat, 0xffffff, px, py, pz, 0, rotY, 0);
                double r = w / 2;
                int centre = V(0, 0, 0, 0, 0, 1, u0 + 0.5 * (u1 - u0), vBot + 0.5 * (vTop - vBot));
                int first = -1;
                for (int s = 0; s <= discSegments; s++)
                {
                    double a = (double)s / discSegments * Math.PI * 2;
                    double x = r * Math.Cos(a), y = r * Math.Sin(a);
                    int i = V(x, y, 0, 0, 0, 1, u0 + (x / r + 1) / 2 * (u1 - u0), vBot + (y / r + 1) / 2 * (vTop - vBot));
                    if (first < 0) first = i;
                }
                for (int i = 0; i < discSegments; i++) T(first + i, first + i + 1, centre);
                End();
                if (shape == null && recordShapes && discSegments != 32) shapes[shapes.Count - 1].verts = 96; // as the web's count
            }
            else
            {
                Begin("PlaneGeometry", mat, 0xffffff, px, py, pz, 0, rotY, 0);
                int a = V(-w / 2, h / 2, 0, 0, 0, 1, u0, vTop);
                V(w / 2, h / 2, 0, 0, 0, 1, u1, vTop);
                V(-w / 2, -h / 2, 0, 0, 0, 1, u0, vBot);
                V(w / 2, -h / 2, 0, 0, 0, 1, u1, vBot);
                T(a, a + 2, a + 1);
                T(a + 2, a + 3, a + 1);
                End();
            }
        }

        /// <summary>
        /// Web b.add(new THREE.IcosahedronGeometry(1, detail), {position, scale}) with an optional per-vertex
        /// stretch of x and z (Landmarks.jsx pinnacle). Flat shaded, 20 * 4^detail triangles.
        /// </summary>
        public void Icosahedron(int detail, double px, double py, double pz, double scx, double scy, double scz, int col, Func<double> rand = null)
        {
            Begin("IcosahedronGeometry", "body", col, px, py, pz, 0, 0, 0, scx, scy, scz);
            double t = (1 + Math.Sqrt(5)) / 2;
            double[] vs = { -1, t, 0, 1, t, 0, -1, -t, 0, 1, -t, 0, 0, -1, t, 0, 1, t, 0, -1, -t, 0, 1, -t, t, 0, -1, t, 0, 1, -t, 0, -1, -t, 0, 1 };
            int[] idx = { 0, 11, 5, 0, 5, 1, 0, 1, 7, 0, 7, 10, 0, 10, 11, 1, 5, 9, 5, 11, 4, 11, 10, 2, 10, 7, 6, 7, 1, 8, 3, 9, 4, 3, 4, 2, 3, 2, 6, 3, 6, 8, 3, 8, 9, 4, 9, 5, 2, 4, 11, 6, 2, 10, 8, 6, 7, 9, 8, 1 };
            int cols = detail + 1;
            var tri = new double[3, 3];
            for (int f = 0; f < idx.Length; f += 3)
            {
                double ax = vs[idx[f] * 3], ay = vs[idx[f] * 3 + 1], az = vs[idx[f] * 3 + 2];
                double bx = vs[idx[f + 1] * 3], by = vs[idx[f + 1] * 3 + 1], bz = vs[idx[f + 1] * 3 + 2];
                double cx = vs[idx[f + 2] * 3], cy = vs[idx[f + 2] * 3 + 1], cz = vs[idx[f + 2] * 3 + 2];
                // THREE.PolyhedronGeometry subdivideFace: a grid of points over the face, then two triangles per cell
                var grid = new double[cols + 1][];
                for (int i = 0; i <= cols; i++)
                {
                    double ajx = ax + (cx - ax) * i / cols, ajy = ay + (cy - ay) * i / cols, ajz = az + (cz - az) * i / cols;
                    double bjx = bx + (cx - bx) * i / cols, bjy = by + (cy - by) * i / cols, bjz = bz + (cz - bz) * i / cols;
                    int rows = cols - i;
                    grid[i] = new double[(rows + 1) * 3];
                    for (int j = 0; j <= rows; j++)
                    {
                        double k = j == 0 && i == cols ? 0 : (double)j / rows;
                        grid[i][j * 3] = ajx + (bjx - ajx) * k;
                        grid[i][j * 3 + 1] = ajy + (bjy - ajy) * k;
                        grid[i][j * 3 + 2] = ajz + (bjz - ajz) * k;
                    }
                }
                for (int i = 0; i < cols; i++)
                {
                    for (int j = 0; j < 2 * (cols - i) - 1; j++)
                    {
                        int k = j / 2;
                        if (j % 2 == 0) { Copy(tri, 0, grid[i], k + 1); Copy(tri, 1, grid[i + 1], k); Copy(tri, 2, grid[i], k); }
                        else { Copy(tri, 0, grid[i], k + 1); Copy(tri, 1, grid[i + 1], k + 1); Copy(tri, 2, grid[i + 1], k); }
                        // project on the unit sphere, optional stretch, flat normal
                        for (int q = 0; q < 3; q++)
                        {
                            double l = Math.Sqrt(tri[q, 0] * tri[q, 0] + tri[q, 1] * tri[q, 1] + tri[q, 2] * tri[q, 2]);
                            tri[q, 0] /= l; tri[q, 1] /= l; tri[q, 2] /= l;
                            if (rand != null) { tri[q, 0] *= 0.85 + rand() * 0.3; tri[q, 2] *= 0.85 + rand() * 0.3; }
                        }
                        double ux = tri[1, 0] - tri[0, 0], uy = tri[1, 1] - tri[0, 1], uz = tri[1, 2] - tri[0, 2];
                        double vx = tri[2, 0] - tri[0, 0], vy = tri[2, 1] - tri[0, 1], vz = tri[2, 2] - tri[0, 2];
                        double nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
                        // the normal goes through V's "n / scale" rule: pre-multiply so the result is the true face normal direction
                        int i0 = V(tri[0, 0], tri[0, 1], tri[0, 2], nx, ny, nz, 0, 0);
                        V(tri[1, 0], tri[1, 1], tri[1, 2], nx, ny, nz, 0, 0);
                        V(tri[2, 0], tri[2, 1], tri[2, 2], nx, ny, nz, 0, 0);
                        T(i0, i0 + 1, i0 + 2);
                    }
                }
            }
            End();
        }

        private static void Copy(double[,] tri, int q, double[] row, int k)
        {
            tri[q, 0] = row[k * 3]; tri[q, 1] = row[k * 3 + 1]; tri[q, 2] = row[k * 3 + 2];
        }
    }
}
