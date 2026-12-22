// People (World/CrowdRenderer.cs): port of the web's people v2 material (web/src/game/world/models/people.js
// vertexCommonV2 + vertexSetupV2). One mesh holds every optional part; uv0 = (part, limb, shade) says what each
// vertex is, two instanced vectors say who the person is, and the vertex shader does all the motion (walking a
// beat, sitting, phone, waving at the train). Lit per vertex; instanced: one draw per mesh.
//   _P0 = top, bottom, skin colour (0xRRGGBB as a float), flags (see Flags() in CrowdRenderer.cs)
//   _P1 = walking speed (m/s), beat length (m), phase 0..1, pose (CrowdPlan)
// The mesh is stored mirrored in x (as glTFast models are) so an instance matrix is a plain rotation; the web's
// pose maths runs in the web's own person frame (faces +x, y up, z right).
Shader "BharatRail/Crowd"
{
    Properties { [HideInInspector] _Dummy ("", Float) = 0 }
    SubShader
    {
        Tags { "Queue" = "Geometry" "RenderType" = "Opaque" "RenderPipeline" = "UniversalPipeline" }

        HLSLINCLUDE
        #include "Assets/_Game/Shaders/BharatRailLighting.hlsl"

        UNITY_INSTANCING_BUFFER_START(Props)
            UNITY_DEFINE_INSTANCED_PROP(float4, _P0)
            UNITY_DEFINE_INSTANCED_PROP(float4, _P1)
        UNITY_INSTANCING_BUFFER_END(Props)

        float4 _BharatCrowd;      // time (s), train moving (0/1), soft fill, lamp light at night
        float4 _BharatCrowdTrain; // the player's train (world)

        struct Attributes
        {
            float4 positionOS : POSITION;
            float3 normalOS : NORMAL;
            float3 code : TEXCOORD0; // part, limb, baked shade
            UNITY_VERTEX_INPUT_INSTANCE_ID
        };

        // GLSL mat3 columns written as HLSL rows
        float3x3 RotZ(float a) { float s, c; sincos(a, s, c); return float3x3(c, -s, 0, s, c, 0, 0, 0, 1); }
        float3x3 RotX(float a) { float s, c; sincos(a, s, c); return float3x3(1, 0, 0, 0, c, -s, 0, s, c); }
        float3x3 RotY(float a) { float s, c; sincos(a, s, c); return float3x3(c, 0, s, 0, 1, 0, -s, 0, c); }
        float Ease(float x) { x = saturate(x); return x * x * (3.0 - 2.0 * x); }
        float3 Unpack(float v) { return floor(fmod(float3(v / 65536.0, v / 256.0, v), 256.0)) / 255.0; }

        struct Posed { float3 position; float3 normal; float3 paint; float lamp; float face; float disc; };

        Posed Pose(Attributes v)
        {
            float4 p0 = UNITY_ACCESS_INSTANCED_PROP(Props, _P0);
            float4 p1 = UNITY_ACCESS_INSTANCED_PROP(Props, _P1);
            float flags = p0.w;
            float sari = fmod(flags, 2.0);
            float load = fmod(floor(flags / 2.0), 2.0);
            float bag = fmod(floor(flags / 4.0), 2.0);
            float hair = fmod(floor(flags / 8.0), 4.0);
            float beard = fmod(floor(flags / 32.0), 4.0);
            float garm = fmod(floor(flags / 128.0), 4.0);
            float lamp = fmod(floor(flags / 512.0), 16.0) / 15.0;

            float3 position = float3(-v.positionOS.x, v.positionOS.yz);
            float3 normal = float3(-v.normalOS.x, v.normalOS.yz);
            float part = floor(v.code.x + 0.5);
            float limb = floor(v.code.y + 0.5);

            // display (sRGB) values of the web's linear constants
            float3 pc = Unpack(p0.z);
            if (part == 1.0) pc = Unpack(p0.x);
            else if (part == 2.0 || part == 7.0) pc = Unpack(p0.y);
            else if (part == 3.0) pc = float3(0.11, 0.10, 0.09);
            else if (part == 4.0) pc = float3(0.19, 0.17, 0.15);
            else if (part == 5.0) pc = load > 0.5 ? float3(0.72, 0.64, 0.48) : float3(0.38, 0.27, 0.19);
            else if (part == 6.0) pc = float3(0.34, 0.34, 0.35); // contact shadow (the web's is black; softer here)
            else if (part == 8.0) pc = lerp(Unpack(p0.x), float3(0.97, 0.965, 0.955), 0.6);
            else if (part == 9.0) pc = float3(0.83, 0.81, 0.78);

            float speed = p1.x, range = p1.y, ph = p1.z, mode = floor(p1.w + 0.5);
            float t = _BharatCrowd.x + ph * 37.0;
            float travel = 0.0, yaw = 0.0, legA = 0.0, kneeL = 0.0, kneeR = 0.0, armA = 0.0, bob = 0.0;
            float headA = 0.35 * sin(t * 0.23 + ph * 9.0), headT = 0.0, headR = 0.0;
            if (mode == 1.0 || mode == 13.0)
            {
                float gait = 1.0;
                if (mode == 1.0)
                {
                    // walk the beat, slow down, turn round over 0.9 s, walk back
                    float tw = range / max(speed, 0.1), tt = 0.9;
                    float per = 2.0 * (tw + tt);
                    float u = t - per * floor(t / per);
                    if (u < tw) travel = u * speed;
                    else if (u < tw + tt) { travel = range; yaw = 3.14159 * Ease((u - tw) / tt); gait = 0.35; }
                    else if (u < 2.0 * tw + tt) { travel = range - (u - tw - tt) * speed; yaw = 3.14159; }
                    else { yaw = 3.14159 * (1.0 + Ease((u - 2.0 * tw - tt) / tt)); gait = 0.35; }
                }
                float stride = t * speed * 4.4;
                legA = 0.42 * gait * sin(stride);
                kneeL = -0.55 * gait * max(0.0, sin(stride + 1.7));
                kneeR = -0.55 * gait * max(0.0, sin(stride + 1.7 + 3.14159));
                armA = -0.32 * gait * sin(stride);
                bob = abs(cos(stride)) * 0.03 * gait;
                headA = 0.0;
            }
            else armA = 0.05 * sin(t * 0.7);
            bool sitting = mode == 2.0 || (mode >= 8.0 && mode < 13.0);
            float3 at = float3(UNITY_MATRIX_M._m03, UNITY_MATRIX_M._m13, UNITY_MATRIX_M._m23);
            bool waving = mode == 3.0 && _BharatCrowd.y > 0.5 && distance(at, _BharatCrowdTrain.xyz) < 160.0;
            if (mode == 4.0) { headA = 0.25 * sin(t * 0.3); headT = -0.12; }
            if (mode == 6.0) headA = 0.5 * sin(t * 0.4 + ph * 5.0);
            if (mode == 7.0) { headA = -0.35; headT = -0.4; }
            if (mode == 8.0) { headA = 0.06 * sin(t * 0.3); headT = -0.45; }
            if (mode == 11.0) { headA = 0.1; headT = -0.5 + 0.03 * sin(t * 0.9); headR = ph > 0.5 ? 0.28 : -0.28; }
            if (mode == 12.0) headA *= 0.6;

            float3x3 R = float3x3(1, 0, 0, 0, 1, 0, 0, 0, 1);
            float3 T = float3(0, 0, 0);
            float3 hip = float3(0, 0.9, 0), knee = float3(0, 0.47, 0);
            bool headPart = limb == 8.0 || limb == 13.0 || limb == 14.0 || limb == 15.0 || limb == 21.0 || limb == 22.0 || limb == 23.0;
            if (limb == 1.0 || limb == 2.0 || limb == 9.0 || limb == 10.0)
            {
                bool left = limb == 1.0 || limb == 9.0;
                float a = left ? legA : -legA;
                float k = left ? kneeL : kneeR;
                if (sitting) { a = 1.5; k = -1.5; }
                float3x3 Rh = RotZ(a);
                if (limb < 3.0) { R = Rh; T = hip - mul(Rh, hip); }
                else
                {
                    float3x3 Rk = RotZ(k);
                    R = mul(Rh, Rk);
                    T = mul(Rh, knee - mul(Rk, knee) - hip) + hip;
                }
            }
            else if (limb == 3.0 || limb == 4.0 || limb == 11.0 || limb == 12.0 || limb == 24.0)
            {
                bool left = limb == 3.0 || limb == 11.0;
                float sd = left ? -1.0 : 1.0;
                float3 sh = float3(0, 1.43, 0.235 * sd), el = float3(0, 1.13, 0.235 * sd);
                float3x3 Ru = RotZ(left ? armA : -armA);
                float3x3 Re = RotZ(mode == 1.0 || mode == 13.0 ? 0.3 : 0.12);
                if (!left && bag > 0.5) { Ru = RotZ(0.0); Re = RotZ(0.1); }
                if (load > 0.5) { Ru = RotX(left ? 2.75 : -2.75); Re = RotX(left ? 0.75 : -0.75); }
                if (!left && waving) { float w = sin(_BharatCrowd.x * 9.0 + ph * 6.0); Ru = RotX(-2.55 + 0.35 * w); Re = RotX(-0.3 * w); }
                if (mode == 4.0 && !left) { Ru = mul(RotZ(0.75), RotX(0.35)); Re = RotZ(2.55); }
                if (mode == 5.0) { Ru = RotX(-sd * 0.6); Re = RotX(sd * 1.55); }
                if (mode == 6.0 && !left) { float g = sin(t * 2.3) * 0.3; Ru = RotZ(0.3 + g * 0.4); Re = RotZ(1.2 + g); }
                if (mode == 7.0 && left) { Ru = mul(RotZ(0.45), RotX(-0.25)); Re = mul(RotZ(1.45), RotX(-0.9)); }
                if (sitting)
                {
                    Ru = RotZ(0.25); Re = mul(RotX(sd * 0.6), RotZ(0.7));
                    if (mode == 8.0) { Ru = RotZ(0.22); Re = mul(RotY(sd * 0.6), RotZ(1.9)); }
                    if (mode == 12.0) { Ru = RotZ(left ? 0.42 : 0.48); Re = mul(RotY(sd * 1.35), RotZ(1.45)); }
                }
                if (limb >= 11.0) { R = mul(Ru, Re); T = mul(Ru, el - mul(Re, el) - sh) + sh; }
                else { R = Ru; T = sh - mul(Ru, sh); }
            }
            else if (headPart)
            {
                float3 neck = float3(0, 1.48, 0);
                R = mul(mul(RotY(headA), RotZ(headT)), RotX(headR));
                T = neck - mul(R, neck);
            }
            else if (sitting && (limb == 5.0 || limb == 18.0 || limb == 19.0))
            {
                R = float3x3(1, 0, 0, 0, 0.45, 0, 0, 0, 1); // skirts fold over the lap
                T = float3(0.14, 0.5225, 0);
            }
            if (sitting && part != 6.0) T.y -= 0.42;
            T.y += bob;
            float3x3 F = RotY(yaw);
            R = mul(F, R);
            T = mul(F, T);
            T.x += travel;

            // parts this person does not have collapse to a point
            bool hide = (limb == 5.0 && sari < 0.5) || (limb == 6.0 && load < 0.5) || (limb == 7.0 && bag < 0.5)
                || (limb == 13.0 && hair < 0.5) || (limb == 14.0 && hair > 0.5)
                || (limb == 21.0 && abs(hair - 1.0) > 0.5) || (limb == 22.0 && abs(hair - 2.0) > 0.5)
                || (limb == 23.0 && beard < 0.5) || (limb == 15.0 && beard < 1.5)
                || (limb == 16.0 && sari < 0.5) || (limb == 17.0 && abs(garm - 2.0) > 0.5)
                || (limb == 18.0 && (garm < 0.5 || garm > 2.5 || sari > 0.5)) || (limb == 19.0 && abs(garm - 3.0) > 0.5)
                || (limb == 24.0 && mode != 4.0 && mode != 8.0);

            Posed o;
            o.position = hide ? float3(0, 0, 0) : mul(R, position) + T;
            o.normal = mul(R, normal);
            o.position.x = -o.position.x;
            o.normal.x = -o.normal.x;
            o.paint = pc * sqrt(1.0 - v.code.z); // the web shades linear values; paints here are display values
            o.lamp = lamp;
            o.face = part == 0.0 && position.y > 1.45 ? 1.0 : 0.0;
            o.disc = part == 6.0 ? 1.0 : 0.0;
            return o;
        }
        ENDHLSL

        Pass
        {
            Name "ForwardLit"
            Tags { "LightMode" = "UniversalForward" }
            Cull Back

            HLSLPROGRAM
            #pragma vertex vert
            #pragma fragment frag
            #pragma target 3.0
            #pragma multi_compile_instancing
            #pragma instancing_options assumeuniformscaling nolightprobe nolightmap nolodfade
            #pragma multi_compile _ _MAIN_LIGHT_SHADOWS _MAIN_LIGHT_SHADOWS_CASCADE
            #pragma multi_compile_fragment _ _SHADOWS_SOFT

            struct Varyings
            {
                float4 positionCS : SV_POSITION;
                float4 lit : TEXCOORD0; // w = eye depth
            #ifdef BHARAT_SHADOWS
                float3 sun : TEXCOORD1;
                float3 positionWS : TEXCOORD2;
            #endif
            };

            float3 PaintToWorking(float3 c)
            {
            #ifdef UNITY_COLORSPACE_GAMMA
                return c;
            #else
                return c * (c * (c * 0.305306011 + 0.682171111) + 0.012522878);
            #endif
            }

            Varyings vert(Attributes v)
            {
                Varyings o;
                UNITY_SETUP_INSTANCE_ID(v);
                Posed p = Pose(v);
                float3 positionWS = TransformObjectToWorld(p.position);
                o.positionCS = TransformWorldToHClip(positionWS);
                float3 n = normalize(TransformObjectToWorldNormal(p.normal));
                float3 paint = PaintToWorking(p.paint);
                // soft bounce fill, and lamp light at night only where there are lamps (added as linear light)
                float3 ambient = BharatAmbient(n);
                float3 extra = _BharatCrowd.z * (1.0 + 1.6 * p.face) + _BharatCrowd.w * p.lamp * float3(1.0, 0.9, 0.74);
                ambient = sqrt(ambient * ambient + extra);
                float3 sun = paint * _MainLightColor.rgb * saturate(dot(n, normalize(_MainLightPosition.xyz)));
            #ifdef BHARAT_SHADOWS
                o.lit.rgb = paint * ambient;
                o.sun = sun;
                o.positionWS = positionWS;
            #else
                o.lit.rgb = paint * ambient + sun;
            #endif
                o.lit.w = o.positionCS.w;
                return o;
            }

            float4 frag(Varyings i) : SV_Target
            {
                float3 col = i.lit.rgb;
            #ifdef BHARAT_SHADOWS
                col += i.sun * BharatShadow(i.positionWS);
            #endif
                float fog = saturate(i.lit.w * unity_FogParams.z + unity_FogParams.w);
                return float4(lerp(unity_FogColor.rgb, col, fog), 1.0);
            }
            ENDHLSL
        }

        Pass
        {
            Name "ShadowCaster"
            Tags { "LightMode" = "ShadowCaster" }
            ZWrite On
            ZTest LEqual
            ColorMask 0
            Cull Back

            HLSLPROGRAM
            #pragma vertex vert
            #pragma fragment frag
            #pragma target 3.0
            #pragma multi_compile_instancing
            #pragma instancing_options assumeuniformscaling nolightprobe nolightmap nolodfade
            float4 vert(Attributes v) : SV_POSITION
            {
                UNITY_SETUP_INSTANCE_ID(v);
                Posed p = Pose(v);
                float3 q = p.disc > 0.5 ? float3(0, 0, 0) : p.position;
                return BharatShadowCasterPosition(TransformObjectToWorld(q), TransformObjectToWorldNormal(p.normal));
            }
            float4 frag() : SV_Target { return 0; }
            ENDHLSL
        }

        Pass
        {
            Name "DepthOnly"
            Tags { "LightMode" = "DepthOnly" }
            ZWrite On
            ColorMask R
            Cull Back

            HLSLPROGRAM
            #pragma vertex vert
            #pragma fragment frag
            #pragma target 3.0
            #pragma multi_compile_instancing
            #pragma instancing_options assumeuniformscaling nolightprobe nolightmap nolodfade
            float4 vert(Attributes v) : SV_POSITION
            {
                UNITY_SETUP_INSTANCE_ID(v);
                return TransformObjectToHClip(Pose(v).position);
            }
            float4 frag() : SV_Target { return 0; }
            ENDHLSL
        }
    }
    Fallback Off
}
