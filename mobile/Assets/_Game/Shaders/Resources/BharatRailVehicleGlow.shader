// Vehicle lamp glows (Train/VehicleVisual.cs): head lamp, marker lamps, tail lamp. Web world/glow.js
// glowVertex / glowFragment: a camera-facing quad with a bright core and a soft halo, additive.
// Same technique as BharatRail/SignalGlow, but the size, colour and brightness are on the MATERIAL (a
// handful of shared materials, one quad mesh for every lamp), and the brightness follows the lamps by
// itself: intensity = lerp(_Day, _Night, _BharatLampLevel) (web createGlowMaterial day/night).
// Mesh: 4 vertices at the lamp centre (the object's origin), uv = the corner (0..1).
// Not ported: the web's fade into fog (fogNear / fogFar) and the fog/rain halo growth (env.halo).
// Loaded with Resources.Load<Shader>("BharatRailVehicleGlow").
Shader "BharatRail/VehicleGlow"
{
    Properties
    {
        _Color ("Colour", Color) = (1, 0.96, 0.88, 1)
        _Size ("Size (m)", Float) = 1
        _Day ("Intensity by day", Float) = 0.15
        _Night ("Intensity at night", Float) = 1.2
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

            fixed4 _Color;
            float _Size;
            float _Day;
            float _Night;
            float _BharatLampLevel;

            struct appdata
            {
                float4 vertex : POSITION;
                float2 uv : TEXCOORD0;
            };
            struct v2f
            {
                float4 pos : SV_POSITION;
                float2 uv : TEXCOORD0;
            };

            v2f vert(appdata v)
            {
                v2f o;
                float3 center = UnityObjectToViewPos(v.vertex.xyz);
                float3 mv = center;
                mv.xy += (v.uv - 0.5) * _Size;
                // nudge towards the camera so the sprite isn't swallowed by the lamp housing
                mv += normalize(-center) * min(0.35, _Size * 0.25);
                o.pos = mul(UNITY_MATRIX_P, float4(mv, 1.0));
                o.uv = v.uv;
                return o;
            }

            fixed4 frag(v2f i) : SV_Target
            {
                float d = length(i.uv - 0.5) * 2.0;
                float core = exp(-d * d * 22.0);
                float halo = exp(-d * d * 4.0) * 0.32;
                float a = (core + halo) * (1.0 - smoothstep(0.8, 1.0, d));
                float intensity = lerp(_Day, _Night, saturate(_BharatLampLevel));
                return fixed4(_Color.rgb * a * intensity, 1.0);
            }
            ENDCG
        }
    }
}
