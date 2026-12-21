# PrintOS

Recomenda o perfil de impressão 3D a partir de perguntas simples, mostra **suportes e camadas críticas**, sugere posições com menos suporte e **fatia direto no navegador** (CuraEngine em WebAssembly). Seus arquivos não saem do seu computador — não há servidor.

Perfil pronto para a **Creality Ender-3 V3 SE** (bico 0,4 mm). Aceita `.3mf` e `.stl`.

## Como usar
Abra o site (GitHub Pages deste repositório), responda as perguntas, abra seu arquivo, clique em *Fatiar* e baixe o G-code.

## Como funciona
- `src/mesh.js` lê STL/3MF (incluindo projetos com várias mesas).
- `src/orient.js` acha os balanços, as camadas críticas e testa posições.
- `src/profile.js` converte as respostas em configurações do CuraEngine.
- `src/gcode.js` + `src/viewer.js` desenham o caminho de extrusão em WebGL (sem bibliotecas).
- O fatiamento usa [cura-wasm](https://github.com/Cloud-CNC/cura-wasm) (CuraEngine compilado com Emscripten).

## Desenvolvimento
```
npm install
node build.mjs     # gera docs/
```

## Licença
AGPL-3.0 (o CuraEngine, incluído no bundle, é AGPL-3.0). Veja `LICENSE`.
