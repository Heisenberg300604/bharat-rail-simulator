// The sky: a port of the web sky shader (web/src/game/components/Environment/Atmosphere.jsx makeSkyMaterial).
// Gradient horizon -> zenith, drifting cloud deck (Changing weather), warm band at dawn/dusk, sun disc and
// glow (a crisp moon at night), twinkling stars, lightning flash. Used as RenderSettings.skybox by
// World/Atmosphere.cs, which sets every property (colours are LINEAR rgb vectors, _SunDir is in web space).
// It lives in a Resources folder so it is always in the build (loaded with Resources.Load).
Shader "BharatRail/Sky"
{
    Properties
    {
        _Horizon ("Horizon (linear rgb)", Vector) = (0.69, 0.72, 0.62, 1)
        _Zenith ("Zenith (linear rgb)", Vector) = (0.14, 0.33, 0.63, 1)
        _SunDir ("Sun direction (web space)", Vector) = (0.55, 0.78, 0.3, 0)
        _SunColor ("Sun glow (linear rgb)", Vector) = (1, 0.88, 0.67, 1)
        _SunVisible ("Sun visible", Float) = 1
        _Night ("Night", Float) = 0
        _Stars ("Stars", Float) = 0
        _Flash ("Lightning flash", Float) = 0
        _Cloud ("Cloud cover", Float) = 0
    }
    SubShader
    {
        Tags { "Queue" = "Background" "RenderType" = "Background" "PreviewType" = "Skybox" }
        Cull Off
        ZWrite Off

        Pass
        {
            HLSLPROGRAM
            #pragma vertex vert
            #pragma fragment frag
            #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Core.hlsl"

            // sRGB encode (the web's colorspace_fragment); defined here because Core.hlsl doesn't include Color.hlsl.
            float3 BrsLinearToSRGB(float3 c)
            {
                float3 lo = c * 12.92;
                float3 hi = 1.055 * pow(max(c, 0.0), 1.0 / 2.4) - 0.055;
                return float3(c.r <= 0.0031308 ? lo.r : hi.r, c.g <= 0.0031308 ? lo.g : hi.g, c.b <= 0.0031308 ? lo.b : hi.b);
            }

            CBUFFER_START(UnityPerMaterial)
                float4 _Horizon;
                float4 _Zenith;
                float4 _SunDir;
                float4 _SunColor;
                float _SunVisible;
                float _Night;
                float _Stars;
                float _Flash;
                float _Cloud;
            CBUFFER_END

            struct Attributes
            {
                float4 positionOS : POSITION;
            };

            struct Varyings
            {
                float4 positionCS : SV_POSITION;
                float3 dir : TEXCOORD0;
            };

            Varyings vert(Attributes v)
            {
                Varyings o;
                o.positionCS = TransformObjectToHClip(v.positionOS.xyz);
                o.dir = v.positionOS.xyz;
                return o;
            }

            float hash3(float3 p)
            {
                p = frac(p * 0.3183099 + 0.1);
                p *= 17.0;
                return frac(p.x * p.y * p.z * (p.x + p.y + p.z));
            }

            float vnoise(float2 p)
            {
                float2 i = floor(p);
                float2 f = frac(p);
                f = f * f * (3.0 - 2.0 * f);
                float a = hash3(float3(i, 1.0));
                float b = hash3(float3(i + float2(1.0, 0.0), 1.0));
                float c = hash3(float3(i + float2(0.0, 1.0), 1.0));
                float e = hash3(float3(i + float2(1.0, 1.0), 1.0));
                return lerp(lerp(a, b, f.x), lerp(c, e, f.x), f.y);
            }

            float4 frag(Varyings i) : SV_Target
            {
                float3 d = normalize(i.dir);
                d.z = -d.z; // Unity z = -web z: from here on everything is in web space, as in the web shader
                float time = _Time.y;
                float3 horizon = _Horizon.rgb;
                float3 sunDir = _SunDir.xyz;
                float3 sunColor = _SunColor.rgb;

                float h = clamp(d.y, 0.0, 1.0);
                float3 col = lerp(horizon, _Zenith.rgb, pow(h, 0.5));

                // cloud layer (Changing weather): a drifting noise deck; more cover = lower threshold, darker base
                float cl = 0.0;
                if (_Cloud > 0.0 && d.y > 0.0)
                {
                    float2 q = d.xz / (d.y + 0.12) * 2.6 + float2(time * 0.006, time * 0.002);
                    float n = vnoise(q) * 0.5 + vnoise(q * 2.3 + 7.1) * 0.3 + vnoise(q * 5.1 + 3.7) * 0.2;
                    float thr = 0.74 - _Cloud * 0.5;
                    float edge = smoothstep(0.0, 0.18, d.y);
                    cl = smoothstep(thr, thr + 0.1, n) * edge * min(1.0, _Cloud * 2.0);
                    float over = smoothstep(0.75, 1.0, _Cloud); // heavy cover closes into one grey deck
                    cl = max(cl, over * edge);
                    float3 lit = lerp(float3(0.97, 0.96, 0.93), sunColor, 0.15);
                    float3 cc = lerp(lit, horizon * 0.72, _Cloud * _Cloud);        // more cover: greyer clouds
                    cc *= lerp(1.0, 0.78, smoothstep(thr, thr + 0.35, n));         // thick parts darker underneath
                    cc = lerp(cc, horizon * 0.55 + 0.02, _Night);                  // night: dark, faintly lit by the town
                    col = lerp(col, cc, cl * 0.95);
                }

                float sun = max(dot(d, sunDir), 0.0);
                // warm band along the horizon on the sun's side at dawn/dusk
                float lowSun = 1.0 - smoothstep(0.05, 0.45, sunDir.y);
                float2 dh = normalize(d.xz + float2(1e-6, 0.0));
                float2 sh = normalize(sunDir.xz + float2(1e-6, 0.0));
                float band = exp(-h * 9.0) * pow(max(dot(dh, sh), 0.0), 2.0);
                col += sunColor * band * lowSun * 0.45 * (1.0 - _Night) * _SunVisible;
                // sun disc + glow (by day) or a crisp moon (by night)
                float disc = _Night > 0.5 ? smoothstep(0.99975, 0.99985, sun) * 1.4 : pow(sun, 700.0) * 4.0;
                col += sunColor * (disc + pow(sun, 10.0) * 0.16 * (1.0 - _Night * 0.7)) * _SunVisible * (1.0 - cl);

                // stars: hashed directions on a fine grid, gently twinkling
                if (_Stars > 0.0 && d.y > 0.0)
                {
                    float3 g = d * 420.0;
                    float3 cell = floor(g);
                    float r = hash3(cell);
                    // a small round point inside the cell, not the whole (square) cell
                    float3 off = float3(hash3(cell + 3.1), hash3(cell + 7.7), hash3(cell + 1.3)) * 0.5 + 0.25;
                    float pt = 1.0 - smoothstep(0.06, 0.2, length(frac(g) - off));
                    float star = step(0.993, r) * pt * smoothstep(0.0, 0.25, d.y);
                    float tw = 0.65 + 0.35 * sin(time * (1.5 + r * 4.0) + r * 40.0);
                    col += float3(0.85, 0.9, 1.0) * star * tw * _Stars * (0.6 + 1.6 * frac(r * 91.7)) * (1.0 - cl);
                }
                col += float3(0.75, 0.8, 1.0) * _Flash; // lightning

                col = max(col, 0.0);
                #ifdef UNITY_COLORSPACE_GAMMA
                    col = BrsLinearToSRGB(col); // the web encodes its linear result for the screen (colorspace_fragment)
                #endif
                return float4(col, 1.0);
            }
            ENDHLSL
        }
    }
    Fallback Off
}
