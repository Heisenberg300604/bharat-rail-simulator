// Signal lamp faces: unlit, the vertex colour as it is (web Signals.jsx: MeshBasicMaterial, toneMapped false).
// In Resources so it is always in the build; loaded by World/SignalRenderer.cs.
// Drawn at the start of the transparent queue WITH depth write: it then needs no depth-prepass /
// shadow passes, whatever the URP asset's depth priming setting is.
Shader "BharatRail/SignalLamp"
{
    SubShader
    {
        Tags { "Queue" = "Transparent-10" "RenderType" = "Opaque" "IgnoreProjector" = "True" }
        Pass
        {
            Cull Off
            ZWrite On
            ZTest LEqual
            Blend Off

            CGPROGRAM
            #pragma vertex vert
            #pragma fragment frag
            #include "UnityCG.cginc"

            struct appdata { float4 vertex : POSITION; fixed4 color : COLOR; };
            struct v2f { float4 pos : SV_POSITION; fixed4 color : COLOR; };

            v2f vert(appdata v)
            {
                v2f o;
                o.pos = UnityObjectToClipPos(v.vertex);
                o.color = v.color;
                return o;
            }

            fixed4 frag(v2f i) : SV_Target
            {
                return fixed4(i.color.rgb, 1);
            }
            ENDCG
        }
    }
}
