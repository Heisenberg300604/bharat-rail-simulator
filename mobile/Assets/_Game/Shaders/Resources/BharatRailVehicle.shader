// Rail vehicles (Train/VehicleModels.cs, Train/RunningGear.cs): one cheap lit shader for the GLB bodies
// (replacing glTFast's PBR shader graphs) and for the procedural stock (web Train.jsx makeMaterials).
// Self-contained like BharatRail/Scenery: main light + ambient probe + linear fog, no keywords that a build
// could strip (the two multi_compile_local switches are always compiled), SRP-batcher compatible.
//   _BASEMAP on : albedo = _BaseMap x _BaseColor (GLB materials with a texture).
//   _BASEMAP off: albedo = _BaseColor (x vertex colour when _VertexColor = 1). The mesh's uv then carries
//                 two masks: uv.x = retro-reflective paint (the X and the LV board: glows a little in its
//                 own colour, web makeReflectiveMaterial), uv.y = lamp lens (emissive x _MaskEmission, web
//                 `lamp` material). GLB parts without a texture are written with uv = 0.
//   Vertex alpha (with _VertexColor) = gloss of that part (web roughness per material key).
//   Emission = (_EmissionColor + _EmissionLamp x _BharatLampLevel) x emission map (white without _EMISSIONMAP):
//   _EmissionLamp is what comes on with the lamps at dusk (saloon lights, lit windows).
// Global float _BharatLampLevel = web env.lamps (0 day .. 1 night), set by VehicleVisual.SetLamps.
// Not done (differs from the web's MeshStandardMaterial): no environment reflections, no normal / metallic
// maps, does not RECEIVE shadows (it casts them), not lit by the headlight spot.
// Loaded with Resources.Load<Shader>("BharatRailVehicle").
Shader "BharatRail/Vehicle"
{
    Properties
    {
        [MainTexture] _BaseMap ("Base map", 2D) = "white" {}
        [MainColor] _BaseColor ("Base colour", Color) = (1, 1, 1, 1)
        _EmissionMap ("Emission map", 2D) = "white" {}
        [HDR] _EmissionColor ("Emission (always on)", Color) = (0, 0, 0, 0)
        [HDR] _EmissionLamp ("Emission x lamp level", Color) = (0, 0, 0, 0)
        _MaskEmission ("Lamp-lens emission (uv.y mask)", Float) = 0
        _VertexColor ("Use vertex colour (0/1)", Float) = 0
        _Gloss ("Gloss", Range(0, 1)) = 0.2
        [Enum(UnityEngine.Rendering.CullMode)] _Cull ("Cull", Float) = 2
        [HideInInspector] _SrcBlend ("Src blend", Float) = 1
        [HideInInspector] _DstBlend ("Dst blend", Float) = 0
        [HideInInspector] _ZWrite ("Z write", Float) = 1
    }
    SubShader
    {
        Tags { "Queue" = "Geometry" "RenderType" = "Opaque" "RenderPipeline" = "UniversalPipeline" }

        HLSLINCLUDE
        #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Core.hlsl"

        CBUFFER_START(UnityPerMaterial)
            float4 _BaseMap_ST;
            float4 _EmissionMap_ST;
            float4 _BaseColor;
            float4 _EmissionColor;
            float4 _EmissionLamp;
            float _MaskEmission;
            float _VertexColor;
            float _Gloss;
            float _Cull;
            float _SrcBlend;
            float _DstBlend;
            float _ZWrite;
        CBUFFER_END
        ENDHLSL

        Pass
        {
            Name "ForwardLit"
            Tags { "LightMode" = "UniversalForward" }
            Cull [_Cull]
            Blend [_SrcBlend] [_DstBlend]
            ZWrite [_ZWrite]

            HLSLPROGRAM
            #pragma vertex vert
            #pragma fragment frag
            #pragma target 3.0
            #pragma multi_compile_local _ _BASEMAP
            #pragma multi_compile_local _ _EMISSIONMAP

            TEXTURE2D(_BaseMap);
            SAMPLER(sampler_BaseMap);
            TEXTURE2D(_EmissionMap);
            SAMPLER(sampler_EmissionMap);
            float _BharatLampLevel;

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
                float4 paint : TEXCOORD1;        // rgb = paint, a = gloss
                float3 normalWS : TEXCOORD2;
                float4 viewDirDepth : TEXCOORD3; // xyz = to the camera (world), w = view depth (fog)
                float3 ambient : TEXCOORD4;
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
                o.uv = v.uv;
                float4 vc = lerp(float4(1.0, 1.0, 1.0, 1.0), v.color, _VertexColor);
                o.paint = float4(PaintToWorking(vc.rgb) * _BaseColor.rgb, vc.a * _Gloss);
                float3 n = normalize(TransformObjectToWorldNormal(v.normalOS));
                o.normalWS = n;
                o.viewDirDepth = float4(_WorldSpaceCameraPos.xyz - positionWS, o.positionCS.w);
                float4 n4 = float4(n, 1.0);
                o.ambient = max(float3(dot(unity_SHAr, n4), dot(unity_SHAg, n4), dot(unity_SHAb, n4)), 0.0);
                return o;
            }

            float4 frag(Varyings i, FRONT_FACE_TYPE face : FRONT_FACE_SEMANTIC) : SV_Target
            {
                float3 albedo = i.paint.rgb;
                float alpha = _BaseColor.a;
                float2 mask = float2(0.0, 0.0);
            #ifdef _BASEMAP
                float4 texel = SAMPLE_TEXTURE2D(_BaseMap, sampler_BaseMap, i.uv);
                albedo *= texel.rgb;
                alpha *= texel.a;
            #else
                mask = i.uv;
            #endif

                // double-sided parts: the back of a face is lit as its own side
                float3 n = normalize(i.normalWS) * IS_FRONT_VFACE(face, 1.0, -1.0);
                float3 l = normalize(_MainLightPosition.xyz);
                float ndl = saturate(dot(n, l));
                float3 col = albedo * (i.ambient + _MainLightColor.rgb * ndl);

                // one cheap highlight from the sun (paint and glass shine, underframes don't)
                float3 h = normalize(l + normalize(i.viewDirDepth.xyz));
                float spec = pow(saturate(dot(n, h)), 48.0) * i.paint.a * step(0.001, ndl);
                col += _MainLightColor.rgb * spec * 0.6;

                float3 emission = _EmissionColor.rgb + _EmissionLamp.rgb * _BharatLampLevel;
            #ifdef _EMISSIONMAP
                emission *= SAMPLE_TEXTURE2D(_EmissionMap, sampler_EmissionMap, i.uv).rgb;
            #endif
                // web reflectMat: emissiveIntensity = 0.12 + 0.55 x lamps x night, in the paint's own colour
                emission += albedo * (mask.x * (0.12 + 0.55 * _BharatLampLevel * _BharatLampLevel) + mask.y * _MaskEmission);
                col += emission;

                // linear distance fog (World/Atmosphere.cs always uses FogMode.Linear)
                float fog = saturate(i.viewDirDepth.w * unity_FogParams.z + unity_FogParams.w);
                col = lerp(unity_FogColor.rgb, col, fog);
                return float4(col, alpha);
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
            Cull [_Cull]

            HLSLPROGRAM
            #pragma vertex vert
            #pragma fragment frag
            #pragma multi_compile_vertex _ _CASTING_PUNCTUAL_LIGHT_SHADOW
            #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Shadows.hlsl"

            float3 _LightDirection;
            float3 _LightPosition;

            struct ShadowAttributes
            {
                float4 positionOS : POSITION;
                float3 normalOS : NORMAL;
            };

            float4 vert(ShadowAttributes v) : SV_POSITION
            {
                float3 positionWS = TransformObjectToWorld(v.positionOS.xyz);
                float3 normalWS = TransformObjectToWorldNormal(v.normalOS);
            #if _CASTING_PUNCTUAL_LIGHT_SHADOW
                float3 lightDirectionWS = normalize(_LightPosition - positionWS);
            #else
                float3 lightDirectionWS = _LightDirection;
            #endif
                float4 positionCS = TransformWorldToHClip(ApplyShadowBias(positionWS, normalWS, lightDirectionWS));
            #if UNITY_REVERSED_Z
                positionCS.z = min(positionCS.z, UNITY_NEAR_CLIP_VALUE);
            #else
                positionCS.z = max(positionCS.z, UNITY_NEAR_CLIP_VALUE);
            #endif
                return positionCS;
            }

            half4 frag() : SV_Target
            {
                return 0;
            }
            ENDHLSL
        }

        Pass
        {
            Name "DepthOnly"
            Tags { "LightMode" = "DepthOnly" }
            ZWrite On
            ColorMask R
            Cull [_Cull]

            HLSLPROGRAM
            #pragma vertex vert
            #pragma fragment frag

            struct DepthAttributes
            {
                float4 positionOS : POSITION;
            };

            float4 vert(DepthAttributes v) : SV_POSITION
            {
                return TransformObjectToHClip(v.positionOS.xyz);
            }

            half4 frag() : SV_Target
            {
                return 0;
            }
            ENDHLSL
        }
    }
}
