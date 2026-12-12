// Additive glow sprites (web world/glow.js glowVertex / glowFragment): camera-facing quads with a bright
// core and a soft halo. In Resources so it is always in the build; loaded by World/SignalRenderer.cs.
// Mesh layout: the 4 vertices of a sprite all sit at the lamp centre; uv = the corner (0..1),
// uv2.x = the sprite size in metres (0 = hidden), colour = the lamp colour.
// Not ported yet: the web's fade into fog (fogNear / fogFar uniforms).
Shader "BharatRail/SignalGlow"
{
    Properties
    {
        _Intensity ("Intensity", Float) = 0.45
        _Halo ("Halo size factor", Float) = 1
    }
    SubShader
    {
        Tags { "Queue" = "Transparent+5" "RenderType" = "Transparent" "IgnoreProjector" = "True" }
        Pass
        {
            Cull Off
            ZWrite Off
            ZTest LEqual
            Blend One One

            CGPROGRAM
            #pragma vertex vert
            #pragma fragment frag
            #include "UnityCG.cginc"

            float _Intensity;
            float _Halo;

            struct appdata
            {
                float4 vertex : POSITION;
                fixed4 color : COLOR;
                float2 uv : TEXCOORD0;
                float2 uv2 : TEXCOORD1;
            };
            struct v2f
            {
                float4 pos : SV_POSITION;
                float2 uv : TEXCOORD0;
                fixed4 color : COLOR;
            };

            v2f vert(appdata v)
            {
                v2f o;
                float3 center = UnityObjectToViewPos(v.vertex.xyz);
                float size = v.uv2.x * _Halo;
                float3 mv = center;
                mv.xy += (v.uv - 0.5) * size;
                // nudge towards the camera so the sprite isn't swallowed by the lamp housing
                mv += normalize(-center) * min(0.35, size * 0.25);
                o.pos = mul(UNITY_MATRIX_P, float4(mv, 1.0));
                o.uv = v.uv;
                o.color = v.color;
                return o;
            }

            fixed4 frag(v2f i) : SV_Target
            {
                float d = length(i.uv - 0.5) * 2.0;
                float core = exp(-d * d * 22.0);
                float halo = exp(-d * d * 4.0) * 0.32;
                float a = (core + halo) * (1.0 - smoothstep(0.8, 1.0, d));
                return fixed4(i.color.rgb * a * _Intensity, 1.0);
            }
            ENDCG
        }
    }
}
