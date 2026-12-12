// Procedural coach and wagon bodies (Train/CoachBodies.cs; web world/models/coaches.js materials).
// One mesh and one material per coach variant: COLOR.rgb = paint (sRGB bytes), COLOR.a = 1 where the
// vertex belongs to the painted side panel (takes _MainTex), 0 elsewhere (plain vertex colour).
// _MainTex: RGB = the side (Train/CoachTextures.cs), A = the window glow mask; at dusk the windows add
// _GlowTint x mask x _GlowScale x _BharatCoachGlow (web sideMaterial emissiveIntensity = env.lamps x 1.25
// ICF / 1.5 LHB; _BharatCoachGlow is the global lamps level set by CoachBodies.SetLampLevel).
// Self-contained like BharatRail/Scenery (main light + trilight ambient per vertex, the sun's shadow per pixel,
// linear fog computed here; ../BharatRailLighting.hlsl), plus a ShadowCaster pass so the coaches cast shadows
// where the quality tier draws them.
Shader "BharatRail/CoachSide"
{
    Properties
    {
        _MainTex ("Side texture (A = glow mask)", 2D) = "white" {}
        _GlowTint ("Glow tint", Color) = (1, 0.94, 0.81, 1)
        _GlowScale ("Glow scale", Float) = 0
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
            #pragma multi_compile _ _MAIN_LIGHT_SHADOWS _MAIN_LIGHT_SHADOWS_CASCADE
            #pragma multi_compile_fragment _ _SHADOWS_SOFT
            #include "Assets/_Game/Shaders/BharatRailLighting.hlsl"

            TEXTURE2D(_MainTex);
            SAMPLER(sampler_MainTex);
            CBUFFER_START(UnityPerMaterial)
                float4 _MainTex_ST;
                float4 _GlowTint;
                float _GlowScale;
            CBUFFER_END
            float _BharatCoachGlow;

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
                float3 light : TEXCOORD1;    // ambient + sun; with shadows: ambient
                float4 paint : TEXCOORD2;    // rgb paint, a = textured
                float viewDepth : TEXCOORD3;
            #ifdef BHARAT_SHADOWS
                float3 sun : TEXCOORD4;      // sun (x the shadow per pixel)
                float3 positionWS : TEXCOORD5;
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
                float3 positionWS = TransformObjectToWorld(v.positionOS.xyz);
                o.positionCS = TransformWorldToHClip(positionWS);
                float3 n = normalize(TransformObjectToWorldNormal(v.normalOS));
                float3 l = normalize(_MainLightPosition.xyz);
                float3 ambient = BharatAmbient(n);
            #ifdef BHARAT_SHADOWS
                o.light = ambient;
                o.sun = _MainLightColor.rgb * saturate(dot(n, l));
                o.positionWS = positionWS;
            #else
                o.light = ambient + _MainLightColor.rgb * saturate(dot(n, l));
            #endif
                o.paint = float4(PaintToWorking(v.color.rgb), v.color.a);
                o.uv = v.uv;
                o.viewDepth = o.positionCS.w;
                return o;
            }

            float4 frag(Varyings i) : SV_Target
            {
                float4 texel = SAMPLE_TEXTURE2D(_MainTex, sampler_MainTex, i.uv);
                float side = step(0.5, i.paint.a);
            #ifdef BHARAT_SHADOWS
                float3 light = i.light + i.sun * BharatShadow(i.positionWS);
            #else
                float3 light = i.light;
            #endif
                float3 col = lerp(i.paint.rgb, texel.rgb, side) * light;
                col += _GlowTint.rgb * (texel.a * side * _GlowScale * _BharatCoachGlow);
                // linear distance fog (World/Atmosphere.cs always uses FogMode.Linear)
                float fog = saturate(i.viewDepth * unity_FogParams.z + unity_FogParams.w);
                col = lerp(unity_FogColor.rgb, col, fog);
                return float4(col, 1.0);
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
            #include "Assets/_Game/Shaders/BharatRailLighting.hlsl"

            CBUFFER_START(UnityPerMaterial)
                float4 _MainTex_ST;
                float4 _GlowTint;
                float _GlowScale;
            CBUFFER_END

            struct ShadowAttributes
            {
                float4 positionOS : POSITION;
                float3 normalOS : NORMAL;
            };

            float4 vert(ShadowAttributes v) : SV_POSITION
            {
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
            #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Core.hlsl"

            CBUFFER_START(UnityPerMaterial)
                float4 _MainTex_ST;
                float4 _GlowTint;
                float _GlowScale;
            CBUFFER_END

            struct DepthAttributes
            {
                float4 positionOS : POSITION;
            };

            float4 vert(DepthAttributes v) : SV_POSITION
            {
                return TransformObjectToHClip(v.positionOS.xyz);
            }
            float4 frag() : SV_Target { return 0; }
            ENDHLSL
        }
    }
    Fallback Off
}
