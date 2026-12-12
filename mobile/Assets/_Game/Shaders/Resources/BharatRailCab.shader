// The loco cab seen in cab view (Train/CabInterior.cs): vertex colour x texture, lit per vertex by the
// main light and the ambient probe, plus two glows:
//   _Emission  the texture lights itself (the instrument panel: web emissiveMap = the live canvas)
//   _Glow      a flat colour added everywhere (the cab lamp after dark: web emissive CAB_WARM on the cab
//              body, and the lamp's own panel)
// One shader for the static cab, the panel faces, the handles, the wipers and the lamp (4 materials,
// SRP-batched). No shadows cast or received, as on the web. No fog: everything is within 3 m of the eye.
// Loaded with Resources.Load<Shader>("BharatRailCab").
Shader "BharatRail/Cab"
{
    Properties
    {
        _MainTex ("Texture", 2D) = "white" {}
        _Emission ("Texture self-light", Float) = 0
        _Glow ("Added glow", Color) = (0, 0, 0, 0)
    }
    SubShader
    {
        Tags { "Queue" = "Geometry" "RenderType" = "Opaque" "RenderPipeline" = "UniversalPipeline" }

        Pass
        {
            Name "ForwardLit"
            Tags { "LightMode" = "UniversalForward" }
            Cull Back

            HLSLPROGRAM
            #pragma vertex vert
            #pragma fragment frag
            #pragma target 3.0
            #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Core.hlsl"

            TEXTURE2D(_MainTex);
            SAMPLER(sampler_MainTex);
            CBUFFER_START(UnityPerMaterial)
                float4 _MainTex_ST;
                float _Emission;
                float4 _Glow;
            CBUFFER_END

            struct Attributes
            {
                float4 positionOS : POSITION;
                float3 normalOS : NORMAL;
                float4 color : COLOR;
                float2 uv : TEXCOORD0;
            };

            struct Varyings
            {
                float4 positionCS : SV_POSITION;
                float2 uv : TEXCOORD0;
                float3 lit : TEXCOORD1;   // paint x (ambient + sun)
                float3 self : TEXCOORD2;  // paint x _Emission + glow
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
                o.lit = paint * (ambient + _MainLightColor.rgb * saturate(dot(n, l)));
                // the glow keeps some of the paint so lit walls do not turn one flat colour
                o.self = paint * _Emission + _Glow.rgb * lerp(float3(1.0, 1.0, 1.0), paint, 0.6);
                o.uv = v.uv;
                return o;
            }

            float4 frag(Varyings i) : SV_Target
            {
                float3 texel = SAMPLE_TEXTURE2D(_MainTex, sampler_MainTex, i.uv).rgb;
                return float4(texel * i.lit + texel * i.self, 1.0);
            }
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
            #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Core.hlsl"

            CBUFFER_START(UnityPerMaterial)
                float4 _MainTex_ST;
                float _Emission;
                float4 _Glow;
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
