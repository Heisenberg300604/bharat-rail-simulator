// Lineside scenery (houses, trees, props, animals): the web kit material (web/src/game/world/sceneryAtlas.js
// makeKitMaterial). Vertex colour x one tile of the 8 x 4 scenery atlas; the tile repeats with frac() so a
// 20 m wall shows five windows, not one stretched window; windows and shop boards light up at night.
// Mesh layout (World/SceneryBuilder.cs): COLOR = paint (sRGB bytes), TEXCOORD0 = (u, v, tile + seed) where
// tile = floor(z) is the atlas tile and frac(z) a per-object seed that decides which windows are lit.
// Self-contained like BharatRail/Water (main light, ambient probe, linear fog computed here).
// Loaded with Resources.Load<Shader>("BharatRailScenery"). Global float _BharatKitGlow = night glow (0 = day).
Shader "BharatRail/Scenery"
{
    Properties
    {
        _MainTex ("Scenery atlas", 2D) = "white" {}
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
            #pragma multi_compile_instancing
            #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Core.hlsl"

            TEXTURE2D(_MainTex);
            SAMPLER(sampler_MainTex);
            CBUFFER_START(UnityPerMaterial)
                float4 _MainTex_ST;
            CBUFFER_END
            float _BharatKitGlow;

            // Road vehicles (World/RoadBuilder.cs) are drawn instanced: parts built pure white take the
            // vehicle's own paint (the web's paint mask, world/models/roadVehicles.js).
            UNITY_INSTANCING_BUFFER_START(PerVehicle)
                UNITY_DEFINE_INSTANCED_PROP(float4, _Paint)
            UNITY_INSTANCING_BUFFER_END(PerVehicle)

            struct Attributes
            {
                float4 positionOS : POSITION;
                float3 normalOS : NORMAL;
                float4 color : COLOR;
                float3 uvt : TEXCOORD0;
                UNITY_VERTEX_INPUT_INSTANCE_ID
            };

            struct Varyings
            {
                float4 positionCS : SV_POSITION;
                float3 uvt : TEXCOORD0;
                float3 lit : TEXCOORD1;      // paint x (ambient + sun)
                float viewDepth : TEXCOORD2;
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
                float3 paint = v.color.rgb;
            #ifdef UNITY_INSTANCING_ENABLED
                if (min(paint.r, min(paint.g, paint.b)) > 0.995) paint = UNITY_ACCESS_INSTANCED_PROP(PerVehicle, _Paint).rgb;
            #endif
                float3 positionWS = TransformObjectToWorld(v.positionOS.xyz);
                o.positionCS = TransformWorldToHClip(positionWS);
                float3 n = normalize(TransformObjectToWorldNormal(v.normalOS));
                float3 l = normalize(_MainLightPosition.xyz);
                float4 n4 = float4(n, 1.0);
                float3 ambient = max(float3(dot(unity_SHAr, n4), dot(unity_SHAg, n4), dot(unity_SHAb, n4)), 0.0);
                // flat shaded: every corner of a face carries the face normal, so lighting per vertex is exact
                o.lit = PaintToWorking(paint) * (ambient + _MainLightColor.rgb * saturate(dot(n, l)));
                o.uvt = v.uvt;
                o.viewDepth = o.positionCS.w;
                return o;
            }

            float4 frag(Varyings i) : SV_Target
            {
                float tileId = floor(i.uvt.z);
                float2 cell = float2(fmod(tileId, 8.0), floor(tileId / 8.0));
                float2 f = frac(i.uvt.xy);
                float2 inner = lerp(float2(0.02, 0.02), float2(0.98, 0.98), f);
                float2 auv = float2((cell.x + inner.x) / 8.0, (3.0 - cell.y + inner.y) / 4.0);
                float2 gs = float2(0.96 / 8.0, 0.96 / 4.0);
                float4 texel = SAMPLE_TEXTURE2D_GRAD(_MainTex, sampler_MainTex, auv, ddx(i.uvt.xy) * gs, ddy(i.uvt.xy) * gs);
                float3 col = i.lit * texel.rgb;

                if (_BharatKitGlow > 0.0)
                {
                    if (tileId == 1.0 || tileId == 2.0 || tileId == 4.0)
                    {
                        float2 cellId = floor(i.uvt.xy);
                        float inWin = step(0.29, f.x) * step(f.x, 0.71) * step(0.34, f.y) * step(f.y, 0.74);
                        float h = frac(sin(dot(cellId + frac(i.uvt.z) * 57.0, float2(12.9898, 78.233))) * 43758.5453);
                        float3 warm = lerp(float3(1.0, 0.72, 0.38), float3(0.8, 0.92, 1.0), step(0.82, h));
                        col += warm * inWin * step(0.55, h) * _BharatKitGlow * (0.7 + 0.6 * frac(h * 13.7));
                    }
                    else if (tileId >= 16.0 && tileId < 24.0)
                    {
                        col += texel.rgb * 0.35 * _BharatKitGlow;   // shop boards lit by a tube light
                    }
                }

                // linear distance fog (World/Atmosphere.cs always uses FogMode.Linear)
                float fog = saturate(i.viewDepth * unity_FogParams.z + unity_FogParams.w);
                col = lerp(unity_FogColor.rgb, col, fog);
                return float4(col, 1.0);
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
            #pragma multi_compile_instancing
            #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Core.hlsl"

            struct DepthAttributes
            {
                float4 positionOS : POSITION;
                UNITY_VERTEX_INPUT_INSTANCE_ID
            };

            float4 vert(DepthAttributes v) : SV_POSITION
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
