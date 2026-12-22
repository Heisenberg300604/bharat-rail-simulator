// Track bed and lineside models (World/TrackBuilder.cs ballast and loose stones, World/LinesideBuilder.cs OHE
// masts, SignalRenderer posts, track machines): texture x vertex colour, sun + trilight ambient + linear fog.
// The cheapest lit shader of the game: lighting per vertex, one texture read, GPU instanced. Receives the
// sun's shadow (Medium/High). Vertex colours are display (sRGB) values, as in BharatRail/Scenery.
// Loaded with Resources.Load<Shader>("BharatRailTrack").
Shader "BharatRail/Track"
{
    Properties
    {
        _MainTex ("Texture", 2D) = "white" {}
        _Emit ("Self-lit (LED boards)", Range(0, 1)) = 0
    }
    SubShader
    {
        Tags { "Queue" = "Geometry" "RenderType" = "Opaque" "RenderPipeline" = "UniversalPipeline" }

        HLSLINCLUDE
        #include "Assets/_Game/Shaders/BharatRailLighting.hlsl"
        CBUFFER_START(UnityPerMaterial)
            float4 _MainTex_ST;
            float _Emit;
        CBUFFER_END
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
            #pragma multi_compile _ _MAIN_LIGHT_SHADOWS _MAIN_LIGHT_SHADOWS_CASCADE
            #pragma multi_compile_fragment _ _SHADOWS_SOFT

            TEXTURE2D(_MainTex);
            SAMPLER(sampler_MainTex);

            struct Attributes
            {
                float4 positionOS : POSITION;
                float3 normalOS : NORMAL;
                float4 color : COLOR;
                float2 uv : TEXCOORD0;
                UNITY_VERTEX_INPUT_INSTANCE_ID
            };

            struct Varyings
            {
                float4 positionCS : SV_POSITION;
                float3 uvDepth : TEXCOORD0;
                float3 lit : TEXCOORD1;
            #ifdef BHARAT_SHADOWS
                float3 sun : TEXCOORD2;
                float3 positionWS : TEXCOORD3;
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
                float3 positionWS = TransformObjectToWorld(v.positionOS.xyz);
                o.positionCS = TransformWorldToHClip(positionWS);
                float3 n = normalize(TransformObjectToWorldNormal(v.normalOS));
                float3 l = normalize(_MainLightPosition.xyz);
                float3 p = PaintToWorking(v.color.rgb);
                float3 sun = p * _MainLightColor.rgb * saturate(dot(n, l));
            #ifdef BHARAT_SHADOWS
                o.lit = p * BharatAmbient(n);
                o.sun = sun;
                o.positionWS = positionWS;
            #else
                o.lit = p * BharatAmbient(n) + sun;
            #endif
                o.uvDepth = float3(v.uv, o.positionCS.w);
                return o;
            }

            float4 frag(Varyings i) : SV_Target
            {
                float3 texel = SAMPLE_TEXTURE2D(_MainTex, sampler_MainTex, i.uvDepth.xy).rgb;
            #ifdef BHARAT_SHADOWS
                float3 col = (i.lit + i.sun * BharatShadow(i.positionWS)) * texel;
            #else
                float3 col = i.lit * texel;
            #endif
                col = lerp(col, texel, _Emit);
                float fog = saturate(i.uvDepth.z * unity_FogParams.z + unity_FogParams.w);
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
            #pragma multi_compile_instancing
            struct A { float4 positionOS : POSITION; float3 normalOS : NORMAL; UNITY_VERTEX_INPUT_INSTANCE_ID };
            float4 vert(A v) : SV_POSITION
            {
                UNITY_SETUP_INSTANCE_ID(v);
                return BharatShadowCasterPosition(TransformObjectToWorld(v.positionOS.xyz), TransformObjectToWorldNormal(v.normalOS));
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
            #pragma multi_compile_instancing
            struct A { float4 positionOS : POSITION; UNITY_VERTEX_INPUT_INSTANCE_ID };
            float4 vert(A v) : SV_POSITION
            {
                UNITY_SETUP_INSTANCE_ID(v);
                return TransformObjectToHClip(v.positionOS.xyz);
            }
            float4 frag() : SV_Target { return 0; }
            ENDHLSL
        }
    }
    Fallback Off
}
