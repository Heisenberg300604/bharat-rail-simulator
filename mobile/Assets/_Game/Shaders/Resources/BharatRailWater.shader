// River water: the look of the web water material (web/src/game/components/Environment/Terrain.jsx
// makeWaterMaterial): a smooth, slightly transparent surface whose normal ripples with time.
// Self-contained (main light with its shadow, trilight ambient, linear distance fog computed here;
// ../BharatRailLighting.hlsl) so it does not depend on the URP lit-shader internals. The horizon (= fog) colour stands in for the web's reflection map.
Shader "BharatRail/Water"
{
    Properties
    {
        _BaseColor ("Colour", Color) = (0.31, 0.48, 0.47, 1)
        _Opacity ("Opacity", Float) = 0.93
    }
    SubShader
    {
        Tags { "Queue" = "Transparent" "RenderType" = "Transparent" "IgnoreProjector" = "True" "RenderPipeline" = "UniversalPipeline" }
        Blend SrcAlpha OneMinusSrcAlpha
        ZWrite Off

        Pass
        {
            Name "ForwardLit"
            Tags { "LightMode" = "UniversalForward" }

            HLSLPROGRAM
            #pragma vertex vert
            #pragma fragment frag
            #pragma multi_compile _ _MAIN_LIGHT_SHADOWS _MAIN_LIGHT_SHADOWS_CASCADE
            #pragma multi_compile_fragment _ _SHADOWS_SOFT
            #include "Assets/_Game/Shaders/BharatRailLighting.hlsl"

            CBUFFER_START(UnityPerMaterial)
                float4 _BaseColor;
                float _Opacity;
            CBUFFER_END

            struct Attributes
            {
                float4 positionOS : POSITION;
            };

            struct Varyings
            {
                float4 positionCS : SV_POSITION;
                float3 positionWS : TEXCOORD0;
                float viewDepth : TEXCOORD1;
            };

            Varyings vert(Attributes v)
            {
                Varyings o;
                o.positionWS = TransformObjectToWorld(v.positionOS.xyz);
                o.positionCS = TransformWorldToHClip(o.positionWS);
                o.viewDepth = o.positionCS.w;
                return o;
            }

            float4 frag(Varyings i) : SV_Target
            {
                float2 q = i.positionWS.xz;
                float t = _Time.y;
                // the web's ripple normal
                float3 n = normalize(float3(
                    sin(q.x * 0.21 + t * 1.3) * 0.05 + sin(q.y * 0.37 - t * 0.9) * 0.035 + sin((q.x - q.y) * 0.9 + t * 2.1) * 0.02,
                    1.0,
                    cos(q.y * 0.18 + t) * 0.05 + sin((q.x + q.y) * 0.5 + t * 1.7) * 0.03));
                float3 v = normalize(_WorldSpaceCameraPos - i.positionWS);
                float3 l = normalize(_MainLightPosition.xyz);
                float3 lightCol = _MainLightColor.rgb * BharatShadow(i.positionWS);
                // ambient for an upward surface
                float3 ambient = BharatAmbient(float3(0.0, 1.0, 0.0));

                float3 col = _BaseColor.rgb * (ambient + lightCol * saturate(dot(n, l)));
                float fres = 0.04 + 0.96 * pow(1.0 - saturate(dot(n, v)), 5.0);
                col = lerp(col, unity_FogColor.rgb, fres * 0.6);              // the sky near the horizon, mirrored
                float3 hv = normalize(l + v);
                col += lightCol * pow(saturate(dot(n, hv)), 400.0) * 1.5;      // sun glint

                // linear distance fog (World/Atmosphere.cs always uses FogMode.Linear)
                float fog = saturate(i.viewDepth * unity_FogParams.z + unity_FogParams.w);
                col = lerp(unity_FogColor.rgb, col, fog);
                return float4(col, _Opacity);
            }
            ENDHLSL
        }
    }
    Fallback Off
}
