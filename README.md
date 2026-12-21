# glsl-typed

Import `.glsl`, `.vert`, and `.frag` files in TypeScript with type-checked `uniforms` and `attributes` 🎨

```ts
import plasma from "./plasma.glsl";

const program = plasma.compile(gl);
program.render({
  uniforms: {
    uTime: 1,
    uResolution: [w, h] /* ...every declared non-optional uniform is required */,
  },
  attributes: { aPosition: buffer },
  count: 3,
});
program.set({ uTimee: 1 }); // error: did you mean 'uTime'?
```

## Inspiration

TypeScript just released [Content Mappers](<(https://www.typescriptlang.org/docs/handbook/content-mappers/introduction.html)>), which allow third-party programs to provide TypeScript types for different file types. Colin McDonnell wrote [a great explainer](https://colinhacks.com/essays/typescript-content-mappers) that showcases using these for formats like `.sql` and `.graphql`

While most people do WebGL graphics using third party libraries like [three.js](https://threejs.org/), it seemed like Content Mappers could be useful for enabling developers to treat GLSL programs like any other TypeScript module, complete with typing information for attributes and uniforms

Previous approaches, like [typed-glsl](https://github.com/Lusito/typed-glsl), allow for inline GLSL programs with typed parameters, but content mappers enable TypeScript to treat these programs just like any other module file without needing to be inlined

Content Mappers have limitations, though: they only provide type information. Any runtime work needs to be done via a plugin. This project provides such a plugin for Vite

## Setup

`typescript` 7.1 or later is an optional peer dependency: it's what runs the content mapper, so you need it to get the types. The runtime (`compile`, `link`) and the Vite plugin work without it

```sh
npm i glsl-typed
npm i -D typescript@^7.1   # runs the content mapper
npm i -D vite              # only if you use the bundler plugin
```

`tsconfig.json`:

```json
{
  "include": ["src/**/*.ts", "src/**/*.glsl"],
  "contentMappers": [
    {
      "package": "glsl-typed",
      "extensions": [".glsl", ".vert", ".frag"]
    }
  ]
}
```

`vite.config.ts` (content mappers only provide types, so you need a plugin to provide the runtime values):

```ts
import glsl from "glsl-typed/vite";
export default {
  plugins: [glsl()],
};
```

Typecheck with the TS 7.1 compiler: `tsc --noEmit --runExternalCode`

## File formats

- **`.glsl`** (A GLSL program file): Everything before the first `#pragma` is shared by both stages, followed by `#pragma vertex` and `#pragma fragment` sections. The default export is a `Shader` with `compile(gl)`
- **`.vert` / `.frag`** (Vertex and Fragment stages, respectively): Combine with `link(vert, frag)`. Attributes come from the vertex stage; uniforms from both. A uniform declared in both stages with different types becomes `never`

## Type mapping

| GLSL                                                      | TypeScript                                                                   |
| --------------------------------------------------------- | ---------------------------------------------------------------------------- |
| `float`, `int`, `uint`                                    | `number`                                                                     |
| `bool`                                                    | `boolean`                                                                    |
| `vecN`, `ivecN`, `uvecN`, `bvecN`                         | `readonly [number, ...]` tuples (`boolean` for `bvec`)                       |
| `matN`, `matNxM`                                          | `Float32Array` or a tuple of the right length                                |
| `sampler2D`, `samplerCube`, `sampler3D`, `sampler2DArray` | `WebGLTexture` (texture units are assigned for you, also for sampler arrays) |
| `T name[N]`                                               | fixed-length tuple of `T`                                                    |
| `T name[]`                                                | `readonly T[]`                                                               |
| `struct`                                                  | nested object (members can be set partially with `program.set`)              |

## WebGL 1 and WebGL 2

The runtime picks what it can drive from the context it is given. These need a **WebGL 2** context (and an ES 3.00 shader):

- `uint` / `uvecN` uniforms (uploaded with `uniform{N}uiv`)
- non-square matrices: `mat2x3`, `mat2x4`, `mat3x2`, `mat3x4`, `mat4x2`, `mat4x3`
- `sampler3D` and `sampler2DArray`
- integer attributes (`int`, `ivecN`, `uint`, `uvecN`), bound with `vertexAttribIPointer` so the shader sees integers, not floats. `AttributeOptions.type` defaults to `gl.INT` / `gl.UNSIGNED_INT` for them; `normalized` does not apply

On a WebGL 1 context, these types can't appear in a shader that links, so there is nothing to drive

## Runtime API

- `compile(gl, source)` returns a `Program`
- `link(vert, frag)` returns a `Shader`, which can be `compile`d into a `Program`
- `program.use()`, `program.set(partialUniforms)`, `program.render({ uniforms, attributes, count, mode?, first? })`
- `program.gl` and `program.handle` expose the raw context and `WebGLProgram`

Uniforms the driver optimizes out are silently ignored by `set`/`render`

## Initializers

WebGL 2 (ES 3.00) allows for inline initializers on uniforms. Uniforms declared with an inline initializer (`uniform float uGain = 1.0;`) already have a value, so they become optional in the generated types (`uGain?: number`). `render()`/`set()` use the shader's default value for a uniform if the uniform is omitted

While glsl-typed supports this behavior, it is still driver-specific, and some WebGL 2 drivers may still reject inline initializers

## Debugging

The content mapper logs to `stderr` using [`util.debuglog`](https://nodejs.org/docs/latest/api/util.html#utildebuglogsection-callback). Set `NODE_DEBUG=glsl-typed*` in the environment that launches `tsc` or your editor to see the JSON-RPC traffic (`glsl-typed:rpc`) and unparseable declarations (`glsl-typed:transform`)

## Limitations

The scanner only understands top-level `uniform`, `attribute`/`in`, and `struct` declarations. `#include`, `#define`-generated declarations, and `uniform` blocks are not understood. Unrecognized types become `unknown`

Matrix attributes (`in mat4 aModel;`) are not supported: TypeScript rejects them in the generated types, and the runtime does not bind them. Split them into `vec4` columns on your own if you're using them

## Development

The library is written in TypeScript (`src/`) and compiled to `dist/` with `tsc`

The content mapper runs from `dist/mapper.js`, so build before using it from a workspace

```sh
npm run build      # tsc -> dist/
npm run typecheck  # src + tests
npm test           # builds, then runs vitest
```
