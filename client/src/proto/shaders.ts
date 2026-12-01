// Shaders Babylon chargés d'avance. Sans ça, Babylon les importe à la volée ; si le navigateur
// garde en cache une ancienne version des modules préparés par Vite, il reçoit une page HTML à la
// place d'un shader (« '<' : syntax error ») et l'île, les villageois ou les bâtiments disparaissent.
import "@babylonjs/core/Shaders/pbr.vertex";
import "@babylonjs/core/Shaders/pbr.fragment";
import "@babylonjs/core/Shaders/default.vertex";
import "@babylonjs/core/Shaders/default.fragment";
import "@babylonjs/core/Shaders/shadowMap.vertex";
import "@babylonjs/core/Shaders/shadowMap.fragment";
import "@babylonjs/core/Shaders/depthBoxBlur.fragment";
import "@babylonjs/core/Shaders/procedural.vertex";
import "@babylonjs/core/Shaders/postprocess.vertex";
import "@babylonjs/core/Shaders/textureMerger.fragment";
import "@babylonjs/core/Shaders/pass.fragment";
import "@babylonjs/core/Shaders/rgbdDecode.fragment";
import "@babylonjs/core/Shaders/rgbdEncode.fragment";
import "@babylonjs/core/Shaders/copyTextureToTexture.fragment";
import "@babylonjs/core/Shaders/lod.fragment";
import "@babylonjs/core/Shaders/lodCube.fragment";
import "@babylonjs/core/Shaders/ShadersInclude/shadowMapFragmentSoftTransparentShadow";
