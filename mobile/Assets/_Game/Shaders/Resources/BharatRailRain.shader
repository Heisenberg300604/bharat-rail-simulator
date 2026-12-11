// Rain: a port of the web rain shader (web/src/game/components/Environment/Weather.jsx makeRain).
// One draw call of line segments. Each drop is a short streak whose position is computed entirely here from
// time and the camera position: drops fall, wrap around a box that follows the camera and lean with the
// camera's own velocity (the slant seen from a moving train). The CPU does no per-drop work.
// Mesh: 2 vertices per drop, both at the drop's offset inside the box; uv.x = 0 (head) or 1 (tail).
Shader "BharatRail/Rain"
{
    Properties
    {
        _Color ("Colour", Color) = (0.58, 0.66, 0.74, 1)
        _Amount ("Rain amount", Float) = 0
        _Inner ("No rain inside this radius", Float) = 0.5
        _Vel ("Camera velocity", Vector) = (0, 0, 0, 0)
    }
    SubShader
    {
        Tags { "Queue" = "Transparent+50" "RenderType" = "Transparent" "IgnoreProjector" = "True" "RenderPipeline" = "UniversalPipeline" }
        Blend SrcAlpha OneMinusSrcAlpha
        ZWrite Off
        Cull Off

        Pass
        {
            HLSLPROGRAM
            #pragma vertex vert
            #pragma fragment frag
            #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Core.hlsl"

            CBUFFER_START(UnityPerMaterial)
                float4 _Color;
                float4 _Vel;
                float _Amount;
                float _Inner;
            CBUFFER_END

            #define RAIN_BOX 70.0
            #define RAIN_H 32.0
            #define RAIN_FALL 9.0 // m/s terminal velocity of a raindrop

            struct Attributes
            {
                float4 positionOS : POSITION;
                float2 uv : TEXCOORD0;
            };

            struct Varyings
            {
                float4 positionCS : SV_POSITION;
                float alpha : TEXCOORD0;
            };

            float glmod(float x, float y) { return x - y * floor(x / y); }

            Varyings vert(Attributes v)
            {
                Varyings o;
                float3 pos = v.positionOS.xyz;
                float3 cam = _WorldSpaceCameraPos;
                float seed = frac(pos.x * 12.9898 + pos.z * 78.233);
                float3 p;
                p.x = cam.x + glmod(pos.x - cam.x, RAIN_BOX) - RAIN_BOX * 0.5;
                p.z = cam.z + glmod(pos.z - cam.z, RAIN_BOX) - RAIN_BOX * 0.5;
                p.y = cam.y - RAIN_H * 0.35 + glmod(pos.y - _Time.y * RAIN_FALL * (0.85 + 0.3 * seed), RAIN_H);
                // streak = motion during a ~35 ms "exposure", relative to the camera
                float3 rel = float3(-_Vel.x, -RAIN_FALL, -_Vel.z);
                p += rel * 0.035 * v.uv.x;
                float d = distance(p, cam);
                // no rain inside the cab/coach, fade far drops
                o.alpha = smoothstep(_Inner, _Inner + 1.5, d) * (1.0 - smoothstep(RAIN_BOX * 0.3, RAIN_BOX * 0.5, d)) * (0.55 + 0.45 * seed);
                o.positionCS = TransformWorldToHClip(p);
                return o;
            }

            float4 frag(Varyings i) : SV_Target
            {
                return float4(_Color.rgb, i.alpha * _Amount * 0.42);
            }
            ENDHLSL
        }
    }
    Fallback Off
}
