// Passenger coach interior and doorway (Train/CoachInterior.cs): the web interior materials
// (web/src/game/components/Train/CoachInterior.jsx createInteriorMaterials) in one shader.
//   body  : vertex colour, lit, plus the web's "fill" (emissive = paint x _Fill) so the inside stays
//           readable whatever the sun does.
//   lamp  : vertices with COLOR.a = 1 glow (web lamp material, emissive #fff6e2 x _LampGain); they are
//           merged into the body mesh, so body + lamps are ONE draw call.
//   glass : the same shader on a second material with alpha blending (_Opacity 0.16, no depth write).
// Mesh layout: COLOR = paint (sRGB bytes), COLOR.a = lamp flag. Lighting is per vertex (flat boxes).
// Game assumption: the web interior receives the shell's shadow; this shader casts/receives none, so
// the sun's direct share is scaled by _SunShare instead (otherwise the floor would be in full sun).
// Loaded with Resources.Load<Shader>("BharatRailInterior").
Shader "BharatRail/Interior"
{
    Properties
    {
        _Fill ("Fill (emissive share of the paint)", Float) = 0.42
        _LampGain ("Lamp emissive gain", Float) = 0.8
        _LampColor ("Lamp colour", Color) = (1, 0.965, 0.886, 1)
        _SunShare ("Share of direct sun reaching the inside", Float) = 0.25
        _Opacity ("Opacity", Float) = 1
        [HideInInspector] _SrcBlend ("Src blend", Float) = 1
        [HideInInspector] _DstBlend ("Dst blend", Float) = 0
        [HideInInspector] _ZWrite ("Z write", Float) = 1
    }
    SubShader
    {
        Tags { "Queue" = "Geometry" "RenderType" = "Opaque" "RenderPipeline" = "UniversalPipeline" }

        Pass
        {
            Name "ForwardLit"
            Tags { "LightMode" = "UniversalForward" }
            Cull Back
            Blend [_SrcBlend] [_DstBlend]
            ZWrite [_ZWrite]

            HLSLPROGRAM
            #pragma vertex vert
            #pragma fragment frag
            #pragma target 3.0
            #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Core.hlsl"

            CBUFFER_START(UnityPerMaterial)
                float4 _LampColor;
                float _Fill;
                float _LampGain;
                float _SunShare;
                float _Opacity;
                float _SrcBlend;
                float _DstBlend;
                float _ZWrite;
            CBUFFER_END

            struct Attributes
            {
                float4 positionOS : POSITION;
                float3 normalOS : NORMAL;
                float4 color : COLOR;
            };

            struct Varyings
            {
                float4 positionCS : SV_POSITION;
                float3 lit : TEXCOORD0;
                float viewDepth : TEXCOORD1;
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
                float3 positionWS = TransformObjectToWorld(v.positionOS.xyz);
                o.positionCS = TransformWorldToHClip(positionWS);
                float3 n = normalize(TransformObjectToWorldNormal(v.normalOS));
                float3 l = normalize(_MainLightPosition.xyz);
                float4 n4 = float4(n, 1.0);
                float3 ambient = max(float3(dot(unity_SHAr, n4), dot(unity_SHAg, n4), dot(unity_SHAb, n4)), 0.0);
                float3 paint = PaintToWorking(v.color.rgb);
                float3 lit = paint * (ambient + _MainLightColor.rgb * saturate(dot(n, l)) * _SunShare + _Fill);
                // lamp surfaces: add the glow, never brighter than the lamp's own colour (no tone mapping here)
                float3 lampCol = PaintToWorking(_LampColor.rgb);
                float3 glow = min(lit + lampCol * _LampGain, max(lampCol, lit));
                o.lit = lerp(lit, glow, step(0.5, v.color.a));
                o.viewDepth = o.positionCS.w;
                return o;
            }

            float4 frag(Varyings i) : SV_Target
            {
                // linear distance fog (World/Atmosphere.cs always uses FogMode.Linear)
                float fog = saturate(i.viewDepth * unity_FogParams.z + unity_FogParams.w);
                float3 col = lerp(unity_FogColor.rgb, i.lit, fog);
                return float4(col, _Opacity);
            }
            ENDHLSL
        }

        // Opaque material only: CoachInterior.cs switches this pass off on the glass material.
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
            #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Core.hlsl"

            CBUFFER_START(UnityPerMaterial)
                float4 _LampColor;
                float _Fill;
                float _LampGain;
                float _SunShare;
                float _Opacity;
                float _SrcBlend;
                float _DstBlend;
                float _ZWrite;
            CBUFFER_END

            float4 vert(float4 positionOS : POSITION) : SV_POSITION
            {
                return TransformObjectToHClip(positionOS.xyz);
            }
            float4 frag() : SV_Target { return 0; }
            ENDHLSL
        }
    }
    Fallback Off
}
