// Shared lighting helpers for the self-contained BharatRail/* lit shaders (Scenery, Vehicle, CoachSide, Livery,
// Cab, Interior, Water). Include AFTER the pass's #pragma lines.
//
// Ambient: Unity's trilight ambient (RenderSettings.ambientSky/Equator/GroundColor, written by World/Atmosphere.cs)
// evaluated exactly for the normal: n.y > 0 ? lerp(equator, sky, n.y) : lerp(equator, ground, -n.y).
// The colours arrive as globals from Core/AmbientGlobals.cs (w = 1). The ambient probe's L0+L1 (unity_SHAr/g/b,
// what these shaders read before) approximates the same gradient; it remains as the fallback when the globals
// are missing (w = 0: edit mode, non-trilight ambient).
//
// Shadows: the main light's realtime shadow, faded out towards the URP shadow distance. Passes that receive
// shadows declare
//     #pragma multi_compile _ _MAIN_LIGHT_SHADOWS _MAIN_LIGHT_SHADOWS_CASCADE
//     #pragma multi_compile_fragment _ _SHADOWS_SOFT
// (URP sets them from the active URP asset: none on Low, _MAIN_LIGHT_SHADOWS on Medium, _CASCADE + _SOFT on High;
// unused combinations are stripped from the build). Without a keyword BHARAT_SHADOWS is undefined and
// BharatShadow() is the constant 1, so the Low tier pays nothing.

#ifndef BHARAT_RAIL_LIGHTING_INCLUDED
#define BHARAT_RAIL_LIGHTING_INCLUDED

#include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Shadows.hlsl"

#if defined(_MAIN_LIGHT_SHADOWS) || defined(_MAIN_LIGHT_SHADOWS_CASCADE)
    #define BHARAT_SHADOWS 1
#endif

float4 _BharatAmbSky;
float4 _BharatAmbEquator;
float4 _BharatAmbGround;

float3 BharatAmbient(float3 n)
{
    if (_BharatAmbSky.w > 0.5)
    {
        float t = n.y;
        return lerp(_BharatAmbEquator.rgb, t > 0.0 ? _BharatAmbSky.rgb : _BharatAmbGround.rgb, abs(t));
    }
    float4 n4 = float4(n, 1.0);
    return max(float3(dot(unity_SHAr, n4), dot(unity_SHAg, n4), dot(unity_SHAb, n4)), 0.0);
}

// 1 = lit, 0 = in the main light's shadow
half BharatShadow(float3 positionWS)
{
#ifdef BHARAT_SHADOWS
    float4 shadowCoord = TransformWorldToShadowCoord(positionWS, false);
    half s = SampleMainLightRealtimeShadow(shadowCoord, false);
    return lerp(s, half(1.0), GetMainLightShadowFade(positionWS));
#else
    return half(1.0);
#endif
}

// ShadowCaster vertex position: world position pushed along the light and the normal by URP's bias
// (the URP asset's depth/normal bias), clamped to the near plane like URP's own ShadowCasterPass.
float3 _LightDirection;

float4 BharatShadowCasterPosition(float3 positionWS, float3 normalWS)
{
    float4 positionCS = TransformWorldToHClip(ApplyShadowBias(positionWS, normalWS, _LightDirection));
#if UNITY_REVERSED_Z
    positionCS.z = min(positionCS.z, UNITY_NEAR_CLIP_VALUE);
#else
    positionCS.z = max(positionCS.z, UNITY_NEAR_CLIP_VALUE);
#endif
    return positionCS;
}

#endif
