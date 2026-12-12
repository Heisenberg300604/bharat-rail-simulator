// Repainted GLB coach bodies (Train/CoachLiveries.cs; web world/models/coachLiveries.js makeLiveryMaterial).
// The owner's coach models colour every part from a tiny palette texture. CoachLiveries makes a copy of the
// palette per variant: plain colour swaps are written straight into it, and the texels that take the livery
// are flagged with ALPHA = 0. Here a flagged texel is repainted from the position on the coach in the WEB
// vehicle frame (x along the coach, y up from the rail top, z across), so bands, hills and artwork need no
// second model:
//   _LIV_UTKRISHT  cream body, maroon stripe below the windows (ICF)
//   _LIV_HUMSAFAR  white above the side, turquoise body with a lace motif, orange foot with yellow/green hills
//   _LIV_ART       the side samples painted artwork (_LivArt: Tejas, Duronto; Train/LiveryArt.cs)
// _LivToVehicle maps the mesh's object space to the Unity vehicle frame (Train/VehicleContract.cs); the web
// frame is (unity.z, unity.y, unity.x).
// Lighting is self-contained like BharatRail/Scenery (trilight ambient + sun with its shadow, per pixel, with a
// specular highlight from the model's metallic/roughness palette; linear fog computed here; helpers in
// ../BharatRailLighting.hlsl). It is NOT the glTFast PBR graph: no reflection probe. Double sided, as the
// models' materials are. The ShadowCaster pass exists for completeness: VehicleModels gives GLB coaches a
// cheap box that casts instead (web shadowBox), so the detailed body is normally drawn with casting off.
Shader "BharatRail/Livery"
{
    Properties
    {
        baseColorTexture ("Palette (A = 0: takes the livery)", 2D) = "white" {}
        baseColorFactor ("Base colour factor", Color) = (1, 1, 1, 1)
        metallicRoughnessTexture ("Metallic (B) roughness (G)", 2D) = "white" {}
        metallicFactor ("Metallic", Float) = 1
        roughnessFactor ("Roughness", Float) = 1
        emissiveTexture ("Emissive", 2D) = "white" {}
        emissiveFactor ("Emissive factor", Color) = (0, 0, 0, 1)
        _LampScale ("Emissive scale (saloon lights follow the lamps)", Float) = 1
        _LivArt ("Livery artwork", 2D) = "white" {}
        _LivRoof ("Artwork livery: roof colour", Color) = (0.8, 0.8, 0.8, 1)
        _LivEnd ("Artwork livery: end wall colour", Color) = (0.6, 0.62, 0.64, 1)
    }
    SubShader
    {
        Tags { "Queue" = "Geometry" "RenderType" = "Opaque" "RenderPipeline" = "UniversalPipeline" }

        Pass
        {
            Name "ForwardLit"
            Tags { "LightMode" = "UniversalForward" }
            Cull Off

            HLSLPROGRAM
            #pragma vertex vert
            #pragma fragment frag
            #pragma target 3.0
            #pragma multi_compile_local_fragment _LIV_NONE _LIV_UTKRISHT _LIV_HUMSAFAR _LIV_ART
            #pragma multi_compile _ _MAIN_LIGHT_SHADOWS _MAIN_LIGHT_SHADOWS_CASCADE
            #pragma multi_compile_fragment _ _SHADOWS_SOFT
            #include "Assets/_Game/Shaders/BharatRailLighting.hlsl"

            TEXTURE2D(baseColorTexture);
            SAMPLER(sampler_baseColorTexture);
            TEXTURE2D(metallicRoughnessTexture);
            SAMPLER(sampler_metallicRoughnessTexture);
            TEXTURE2D(emissiveTexture);
            SAMPLER(sampler_emissiveTexture);
            TEXTURE2D(_LivArt);
            SAMPLER(sampler_LivArt);
            CBUFFER_START(UnityPerMaterial)
                float4 baseColorTexture_ST;
                float4 baseColorFactor;
                float4 emissiveFactor;
                float4 _LivRoof;
                float4 _LivEnd;
                float4x4 _LivToVehicle;
                float metallicFactor;
                float roughnessFactor;
                float _LampScale;
            CBUFFER_END

            struct Attributes
            {
                float4 positionOS : POSITION;
                float3 normalOS : NORMAL;
                float2 uv : TEXCOORD0;
            };

            struct Varyings
            {
                float4 positionCS : SV_POSITION;
                float2 uv : TEXCOORD0;
                float3 normalWS : TEXCOORD1;
                float3 positionWS : TEXCOORD2;
                float3 livPos : TEXCOORD3;      // web vehicle frame
                float3 livNormal : TEXCOORD4;   // web vehicle frame
                float viewDepth : TEXCOORD5;
            };

            // sRGB 0..255 -> the working colour space
            float3 Liv(float r, float g, float b)
            {
                float3 c = float3(r, g, b) / 255.0;
            #ifdef UNITY_COLORSPACE_GAMMA
                return c;
            #else
                return c * (c * (c * 0.305306011 + 0.682171111) + 0.012522878);
            #endif
            }

            bool LivIsEnd(float3 n) { return abs(n.x) > 0.65; }

            // web ICF_BODY / LHB_BODY (owner's models in the vehicle frame, metres)
            #define ICF_SIDE_BOTTOM 1.0
            #define ICF_BAND_BOTTOM 1.98
            #define LHB_SIDE_BOTTOM 1.06
            #define LHB_WINDOW_BOTTOM 2.06
            #define LHB_SIDE_TOP 3.38
            #define LHB_HALF_LENGTH 11.77

            float3 LiveryColor(float3 p, float3 n, float3 own)
            {
            #if defined(_LIV_UTKRISHT)
                if (LivIsEnd(n)) return Liv(214, 196, 151);                     // #d6c497
                float h = ICF_BAND_BOTTOM - ICF_SIDE_BOTTOM;
                if (p.y < ICF_BAND_BOTTOM - 0.33 * h && p.y > ICF_BAND_BOTTOM - 0.45 * h) return Liv(154, 28, 34); // #9a1c22
                return Liv(230, 212, 166);                                      // #e6d4a6
            #elif defined(_LIV_HUMSAFAR)
                if (p.y > LHB_SIDE_TOP) return Liv(238, 240, 239);              // #eef0ef
                if (LivIsEnd(n)) return Liv(217, 220, 220);                     // #d9dcdc
                float foot = LHB_SIDE_BOTTOM + 0.25;
                if (p.y < foot) return Liv(234, 106, 37);                       // #ea6a25
                float rise = LHB_WINDOW_BOTTOM - LHB_SIDE_BOTTOM - 0.25 - 0.18;
                float yellowTop = foot + rise * pow(0.5 + 0.5 * sin(p.x * 0.52 + 1.3), 1.6);
                float greenTop = foot + 0.75 * rise * pow(0.5 + 0.5 * sin(p.x * 0.83 - 0.6), 2.4);
                if (p.y < greenTop) return Liv(125, 187, 60);                   // #7dbb3c
                if (p.y < yellowTop) return Liv(243, 178, 50);                  // #f3b232
                float2 q = p.xy * 9.0;
                float lace = abs(sin(q.x + sin(q.y * 0.5) * 1.6) * sin(q.y + sin(q.x * 0.5) * 1.6));
                return lerp(Liv(39, 178, 211), Liv(27, 147, 189), smoothstep(0.82, 0.98, lace) * 0.35); // #27b2d3, #1b93bd
            #elif defined(_LIV_ART)
                float u = saturate((p.x + LHB_HALF_LENGTH) / (2.0 * LHB_HALF_LENGTH));
                if (p.z < 0.0) u = 1.0 - u; // read left to right from either side
                float v = saturate((p.y - LHB_SIDE_BOTTOM) / (LHB_SIDE_TOP - LHB_SIDE_BOTTOM));
                float3 art = SAMPLE_TEXTURE2D(_LivArt, sampler_LivArt, float2(u, v)).rgb;
                if (p.y > LHB_SIDE_TOP) return _LivRoof.rgb;
                if (LivIsEnd(n)) return _LivEnd.rgb;
                return art;
            #else
                return own;
            #endif
            }

            Varyings vert(Attributes v)
            {
                Varyings o;
                o.positionWS = TransformObjectToWorld(v.positionOS.xyz);
                o.positionCS = TransformWorldToHClip(o.positionWS);
                o.normalWS = TransformObjectToWorldNormal(v.normalOS);
                float3 pv = mul(_LivToVehicle, float4(v.positionOS.xyz, 1.0)).xyz;
                float3 nv = mul((float3x3)_LivToVehicle, v.normalOS);
                o.livPos = pv.zyx;
                o.livNormal = nv.zyx;
                o.uv = v.uv * baseColorTexture_ST.xy + baseColorTexture_ST.zw;
                o.viewDepth = o.positionCS.w;
                return o;
            }

            float4 frag(Varyings i, FRONT_FACE_TYPE face : FRONT_FACE_SEMANTIC) : SV_Target
            {
                float4 texel = SAMPLE_TEXTURE2D(baseColorTexture, sampler_baseColorTexture, i.uv);
                float3 albedo = texel.rgb * baseColorFactor.rgb;
                float3 painted = LiveryColor(i.livPos, normalize(i.livNormal), albedo);
                if (texel.a < 0.5) albedo = painted;

                float4 mr = SAMPLE_TEXTURE2D(metallicRoughnessTexture, sampler_metallicRoughnessTexture, i.uv);
                float roughness = saturate(mr.g * roughnessFactor);
                float metallic = saturate(mr.b * metallicFactor);

                float3 n = normalize(i.normalWS) * IS_FRONT_VFACE(face, 1.0, -1.0);
                float3 l = normalize(_MainLightPosition.xyz);
                float3 vdir = normalize(_WorldSpaceCameraPos.xyz - i.positionWS);
                float3 ambient = BharatAmbient(n);
                float ndl = saturate(dot(n, l)) * BharatShadow(i.positionWS);
                float3 diffuse = albedo * (1.0 - 0.6 * metallic) * (ambient + _MainLightColor.rgb * ndl);
                // one Blinn-Phong lobe: tighter and stronger on smooth paint, tinted on metal
                float gloss = 1.0 - roughness;
                float shininess = exp2(1.0 + 9.0 * gloss);
                float3 hv = normalize(l + vdir);
                float spec = pow(saturate(dot(n, hv)), shininess) * ndl * gloss * gloss * (0.25 + 0.75 * metallic);
                float3 col = diffuse + lerp(float3(1.0, 1.0, 1.0), albedo, metallic) * _MainLightColor.rgb * spec;

                col += SAMPLE_TEXTURE2D(emissiveTexture, sampler_emissiveTexture, i.uv).rgb * emissiveFactor.rgb * _LampScale;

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
            Cull Off

            HLSLPROGRAM
            #pragma vertex vert
            #pragma fragment frag
            #include "Assets/_Game/Shaders/BharatRailLighting.hlsl"

            CBUFFER_START(UnityPerMaterial)
                float4 baseColorTexture_ST;
                float4 baseColorFactor;
                float4 emissiveFactor;
                float4 _LivRoof;
                float4 _LivEnd;
                float4x4 _LivToVehicle;
                float metallicFactor;
                float roughnessFactor;
                float _LampScale;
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
            Cull Off

            HLSLPROGRAM
            #pragma vertex vert
            #pragma fragment frag
            #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Core.hlsl"

            CBUFFER_START(UnityPerMaterial)
                float4 baseColorTexture_ST;
                float4 baseColorFactor;
                float4 emissiveFactor;
                float4 _LivRoof;
                float4 _LivEnd;
                float4x4 _LivToVehicle;
                float metallicFactor;
                float roughnessFactor;
                float _LampScale;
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
