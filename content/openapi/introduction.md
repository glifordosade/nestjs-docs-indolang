### Pendahuluan

Spesifikasi [OpenAPI](https://swagger.io/specification/) adalah format definisi yang tidak bergantung pada bahasa pemrograman untuk mendeskripsikan RESTful API. Nest menyediakan [module](https://github.com/nestjs/swagger) khusus yang menghasilkan spesifikasi tersebut dari decorator di dalam kode Anda.

#### Instalasi

Untuk memulai, pasang dependensi yang diperlukan:

```bash
$ npm install --save @nestjs/swagger
```

> warning **Peringatan** Jika Anda menggunakan Fastify, pasang juga `@fastify/static`:
>
> ```bash
> $ npm install --save @fastify/static
> ```

#### Bootstrap

Setelah instalasi selesai, buka file `main.ts` dan inisialisasi Swagger menggunakan class `SwaggerModule`:

```typescript
@@filename(main)
import { NestFactory } from '@nestjs/core';
import { SwaggerModule, DocumentBuilder } from '@nestjs/swagger';
import { AppModule } from './app.module.js';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);

  const config = new DocumentBuilder()
    .setTitle('Cats example')
    .setDescription('The cats API description')
    .setVersion('1.0')
    .addTag('cats')
    .build();
  const documentFactory = () => SwaggerModule.createDocument(app, config);
  SwaggerModule.setup('api', app, documentFactory);

  await app.listen(process.env.PORT ?? 3000);
}
await bootstrap();
```

> info **Petunjuk** Membungkus `SwaggerModule.createDocument()` di dalam fungsi factory akan menunda pembuatan dokumen hingga dokumen tersebut pertama kali diminta, sehingga menghemat waktu inisialisasi. Dokumen yang dihasilkan berupa objek yang dapat diserialisasi dan sesuai dengan spesifikasi [OpenAPI Document](https://swagger.io/specification/#openapi-document). Selain menyajikannya melalui HTTP, Anda juga dapat menyimpannya sebagai file JSON atau YAML dan menggunakannya di tempat lain.

> warning **Peringatan** Jika Anda memanggil `createDocument()` secara langsung (bukan di dalam fungsi factory, seperti ditunjukkan di atas), pastikan `app.enableVersioning()` dijalankan terlebih dahulu. Jika tidak, `paths` yang dihasilkan tidak akan menyertakan awalan versi. Pola factory tidak terpengaruh karena dokumen baru dibuat saat pertama kali diminta.

`DocumentBuilder` menyusun dokumen dasar yang sesuai dengan OpenAPI Specification. Berbagai method-nya memungkinkan Anda mengatur property seperti judul, deskripsi, dan versi. Untuk membuat dokumen lengkap (dengan seluruh HTTP route yang telah didefinisikan), gunakan method `createDocument()` dari class `SwaggerModule`. Method ini menerima dua argumen: instance aplikasi dan konfigurasi dokumen dasar yang dikembalikan oleh `DocumentBuilder#build()`. Argumen ketiga yang bersifat opsional, bertipe `SwaggerDocumentOptions`, dibahas pada bagian [opsi dokumen](/openapi/introduction#opsi-dokumen).

Selanjutnya, panggil method `setup()`. Method ini menerima:

1. Path untuk memasang Swagger UI
2. Instance aplikasi
3. Objek dokumen, atau fungsi factory yang mengembalikannya (seperti di atas)
4. Objek konfigurasi opsional (lihat [opsi setup](/openapi/introduction#opsi-setup))

Sekarang jalankan perintah berikut untuk memulai server HTTP:

```bash
$ npm run start
```

Saat aplikasi berjalan, buka browser Anda dan akses `http://localhost:3000/api`. Anda akan melihat Swagger UI.

<figure><img src="/assets/swagger1.png" /></figure>

`SwaggerModule` secara otomatis merefleksikan seluruh endpoint Anda.

> info **Petunjuk** Untuk menghasilkan dan mengunduh file Swagger JSON, akses `http://localhost:3000/api-json` (dengan asumsi dokumentasi Swagger Anda tersedia di `http://localhost:3000/api`).
> Anda juga dapat mengeksposnya pada route pilihan Anda menggunakan opsi `jsonDocumentUrl` pada method `setup()`:
>
> ```typescript
> SwaggerModule.setup('swagger', app, documentFactory, {
>   jsonDocumentUrl: 'swagger/json',
> });
> ```
>
> Ini akan mengeksposnya di `http://localhost:3000/swagger/json`.

> warning **Peringatan** `setup()` menyajikan Swagger UI di `/api`, serta dokumen di `/api-json` dan `/api-yaml` (atau path yang Anda atur melalui `jsonDocumentUrl` dan `yamlDocumentUrl`), kepada siapa pun yang dapat menjangkau aplikasi, di setiap lingkungan. [Guard](/guards) tidak dijalankan untuk route-route ini, sehingga guard global tidak melindunginya, dan pada Express serta Node adapter, [middleware](/middleware) hanya dijalankan untuk route-route tersebut jika didaftarkan sebelum `setup()` dipanggil. Daftarkan `setup()` hanya di luar produksi, atau tempatkan middleware Anda sendiri di depan ketiga path tersebut, karena `app.use('/api', ...)` saja akan membiarkan dua path lainnya tetap terbuka:
>
> ```typescript
> if (process.env.NODE_ENV !== 'production') {
>   SwaggerModule.setup('api', app, documentFactory);
> }
> ```

> info **Petunjuk** Swagger UI bekerja dengan [Content Security Policy](https://developer.mozilla.org/en-US/docs/Web/HTTP/CSP) bawaan dari [security headers](/security/helmet) bawaan Nest. Jika Anda menambahkan skrip melalui `customJs`/`customJsStr`, atau menyajikan Swagger UI melalui HTTP biasa di luar pengembangan lokal, lihat [Swagger UI and GraphQL IDEs](/security/helmet#swagger-ui-dan-ide-graphql) untuk directive yang perlu disesuaikan.

> warning **Peringatan** Sebaliknya, ketika Anda mendaftarkan `helmet` secara langsung dengan Fastify, [CSP](https://developer.mozilla.org/en-US/docs/Web/HTTP/CSP) miliknya dapat memblokir Swagger UI. Untuk menyelesaikan konflik ini, konfigurasikan CSP seperti ditunjukkan di bawah ini:
>
> ```typescript
> app.register(helmet, {
>   contentSecurityPolicy: {
>     directives: {
>       defaultSrc: [`'self'`],
>       styleSrc: [`'self'`, `'unsafe-inline'`],
>       imgSrc: [`'self'`, 'data:', 'validator.swagger.io'],
>       scriptSrc: [`'self'`, `https:`, `'unsafe-inline'`],
>     },
>   },
> });
>
> // If you are not going to use CSP at all, you can use this:
> app.register(helmet, {
>   contentSecurityPolicy: false,
> });
> ```

#### Opsi dokumen

Saat membuat dokumen, Anda dapat meneruskan opsi tambahan untuk menyempurnakan perilaku library. Opsi-opsi ini bertipe `SwaggerDocumentOptions`:

```TypeScript
export interface SwaggerDocumentOptions {
  /**
   * List of modules to include in the specification
   */
  include?: Function[];

  /**
   * Additional, extra models that should be inspected and included in the specification
   */
  extraModels?: Function[];

  /**
   * If `true`, swagger will ignore the global prefix set through `setGlobalPrefix()` method
   */
  ignoreGlobalPrefix?: boolean;

  /**
   * If `true`, swagger will also load routes from the modules imported by `include` modules
   */
  deepScanRoutes?: boolean;

  /**
   * Custom operationIdFactory that will be used to generate the `operationId`
   * based on the `controllerKey`, `methodKey`, and version.
   * @default () => controllerKey_methodKey_version
   */
  operationIdFactory?: OperationIdFactory;

  /**
   * Custom linkNameFactory that will be used to generate the name of links
   * in the `links` field of responses
   *
   * @see [Link objects](https://swagger.io/docs/specification/links/)
   *
   * @default () => `${controllerKey}_${methodKey}_from_${fieldKey}`
   */
  linkNameFactory?: (
    controllerKey: string,
    methodKey: string,
    fieldKey: string
  ) => string;

  /*
   * Generate tags automatically based on the controller name.
   * If `false`, you must use the `@ApiTags()` decorator to define tags.
   * Otherwise, the controller name without the suffix `Controller` will be used.
   * @default true
   */
  autoTagControllers?: boolean;

  /**
   * If `true`, swagger will only include routes that are decorated with the `@ApiIncludeEndpoint()` decorator
   * @default false
   */
  onlyIncludeDecoratedEndpoints?: boolean;

  /**
   * If `true`, `default` values that are non-plain objects at runtime
   * (e.g., `new Date()` or class instances) are omitted from the document,
   * so the document doesn't change on every restart.
   * @default false
   */
  excludeDynamicDefaults?: boolean;

  /**
   * If set, `example` and `examples` values on component schemas are
   * truncated once their nested object/array depth exceeds this number.
   * Per-property `@ApiProperty({ exampleMaxDepth })` overrides it.
   * @default undefined
   */
  exampleMaxDepth?: number;

  /**
   * Converts Standard Schema instances passed to route parameter decorators
   * into OpenAPI schemas (see "Standard Schema (Zod, Valibot)" below).
   */
  standardSchemaConverter?: StandardSchemaConverter;
}
```

Sebagai contoh, untuk menghasilkan nama operasi seperti `createUser` alih-alih `UsersController_createUser`, atur konfigurasi berikut:

```TypeScript
const options: SwaggerDocumentOptions =  {
  operationIdFactory: (
    controllerKey: string,
    methodKey: string
  ) => methodKey
};
const documentFactory = () => SwaggerModule.createDocument(app, config, options);
```

#### Standard Schema (Zod, Valibot)

Decorator parameter route Nest menerima schema yang kompatibel dengan [Standard Schema](https://standardschema.dev/) melalui opsi `schema` (lihat bab [controllers](/controllers#objek-request)):

```typescript
@@filename(cats.controller)
import { Body, Controller, Post } from '@nestjs/common';
import { z } from 'zod';

const createCatSchema = z.object({
  name: z.string(),
  age: z.number().int().positive(),
  breed: z.string(),
});
type CreateCatDto = z.infer<typeof createCatSchema>;

@Controller('cats')
export class CatsController {
  @Post()
  create(@Body({ schema: createCatSchema }) createCatDto: CreateCatDto) {
    return this.catsService.create(createCatDto);
  }
}
```

Module Swagger mengambil schema-schema ini dan mengubahnya menjadi request body dan parameter di dalam dokumen yang dihasilkan.

##### Library yang tidak memerlukan konfigurasi

Jika library validasi Anda mengimplementasikan ekstensi **Standard JSON Schema** (yaitu, schema-nya mengekspos `~standard.jsonSchema`), Nest akan mengonversi schema tersebut sendiri, dan tidak ada yang perlu dikonfigurasi. Zod 4.2 dan versi yang lebih baru, misalnya, mengimplementasikan ekstensi ini. Nest meminta target `openapi-3.0` dan menggunakan varian `input` atau `output`, tergantung pada apakah schema tersebut mendeskripsikan request atau response.

##### Menyediakan konverter

Untuk library yang tidak mengekspos ekstensi tersebut (atau saat Anda ingin mengontrol konversi sendiri), sediakan `standardSchemaConverter` di dalam `SwaggerDocumentOptions`. Konverter ini menerima schema mentah dan `schemaType` yang sedang dihasilkan, lalu mengembalikan schema OpenAPI hasil konversi:

```typescript
standardSchemaConverter?: (
  schema: unknown,
  options: { schemaType: 'input' | 'output' },
) => { schema: unknown; components?: Record<string, any> } | undefined;
```

Nest memanggil konverter sebelum mencoba konversi bawaan. Mengembalikan `undefined` memberi tahu Nest bahwa konverter tidak menangani schema ini, sehingga Nest akan beralih kembali ke konversi bawaan yang dijelaskan di atas. Hal ini membuatnya aman untuk mendukung beberapa library dari satu konverter.

Untuk **Zod**, Anda dapat menggunakan [zod-openapi](https://github.com/samchungy/zod-openapi):

```bash
$ npm i --save-dev zod-openapi
```

```typescript
@@filename(main)
import { SwaggerDocumentOptions, SwaggerModule } from '@nestjs/swagger';
import { createSchema } from 'zod-openapi';

const documentOptions: SwaggerDocumentOptions = {
  standardSchemaConverter: (schema, { schemaType }) => {
    const converted = createSchema(schema as never, {
      io: schemaType,
      openapiVersion: '3.0.0',
    });
    return { schema: converted.schema, components: converted.components };
  },
};

const documentFactory = () =>
  SwaggerModule.createDocument(app, config, documentOptions);
```

Untuk **Valibot**, gunakan [@valibot/to-json-schema](https://github.com/fabian-hiller/valibot/tree/main/packages/to-json-schema):

```bash
$ npm i --save-dev @valibot/to-json-schema
```

```typescript
@@filename(main)
import { SwaggerDocumentOptions } from '@nestjs/swagger';
import { toJsonSchema } from '@valibot/to-json-schema';

const documentOptions: SwaggerDocumentOptions = {
  standardSchemaConverter: (schema, { schemaType }) => ({
    schema: toJsonSchema(schema as never, {
      target: 'openapi-3.0',
      typeMode: schemaType,
    }),
  }),
};
```

Kedua konverter tersebut berbeda dalam satu hal. `createSchema()` dapat mengangkat definisi yang dapat digunakan kembali, sehingga hasilnya membawa map `components`, yang Anda teruskan dan kemudian digabungkan oleh Nest ke dalam komponen bersama dokumen. `toJsonSchema()` mengembalikan satu schema mandiri, sehingga konverter Valibot menghilangkan `components`.

##### Mendukung beberapa library sekaligus

Karena konverter menerima schema sebagai `unknown`, Anda dapat melakukan percabangan berdasarkan vendor schema dan mendukung lebih dari satu library di dalam aplikasi yang sama. Setiap Standard Schema mengekspos vendor-nya di `~standard.vendor`:

```typescript
@@filename(main)
import { SwaggerDocumentOptions } from '@nestjs/swagger';
import { toJsonSchema } from '@valibot/to-json-schema';
import { createSchema } from 'zod-openapi';

function hasVendor(schema: unknown, vendor: string) {
  return (
    !!schema &&
    typeof schema === 'object' &&
    (schema as { '~standard'?: { vendor?: string } })['~standard']?.vendor ===
      vendor
  );
}

const documentOptions: SwaggerDocumentOptions = {
  standardSchemaConverter: (schema, { schemaType }) => {
    if (hasVendor(schema, 'zod')) {
      const converted = createSchema(schema as never, {
        io: schemaType,
        openapiVersion: '3.0.0',
      });
      return { schema: converted.schema, components: converted.components };
    }

    if (hasVendor(schema, 'valibot')) {
      return {
        schema: toJsonSchema(schema as never, {
          target: 'openapi-3.0',
          typeMode: schemaType,
        }),
      };
    }

    // Not handled here - let Nest fall back to native conversion
    return undefined;
  },
};
```

> warning **Peringatan** Selalu lakukan penyempitan tipe berdasarkan vendor sebelum memanggil konverter khusus library. Meneruskan schema Valibot ke `createSchema()` (atau sebaliknya) akan melempar error saat pembuatan dokumen alih-alih gagal dengan aman.

> info **Petunjuk** `schemaType` penting saat schema Anda melakukan transformasi: bentuk `input` adalah apa yang dikirim klien, dan bentuk `output` adalah apa yang diterima handler Anda setelah parsing. Nest meminta varian yang sesuai dengan posisi yang sedang didokumentasikan, jadi teruskan nilai tersebut langsung ke konverter Anda alih-alih melakukan hardcode pada salah satunya.

#### Opsi setup

Anda dapat mengonfigurasi Swagger UI dengan meneruskan objek opsi yang mengimplementasikan interface `SwaggerCustomOptions` sebagai argumen keempat dari method `SwaggerModule#setup()`.

```TypeScript
export interface SwaggerCustomOptions {
  /**
   * If `true`, Swagger resources paths will be prefixed by the global prefix set through `setGlobalPrefix()`.
   * Default: `false`.
   * @see https://docs.nestjs.com/faq/global-prefix
   */
  useGlobalPrefix?: boolean;

  /**
   * If `false`, the Swagger UI will not be served. Only API definitions (JSON and YAML)
   * will be accessible (on `/{path}-json` and `/{path}-yaml`). To fully disable both the Swagger UI and API definitions, use `raw: false`.
   * Default: `true`.
   * @deprecated Use `ui` instead.
   */
  swaggerUiEnabled?: boolean;

  /**
   * If `false`, the Swagger UI will not be served. Only API definitions (JSON and YAML)
   * will be accessible (on `/{path}-json` and `/{path}-yaml`). To fully disable both the Swagger UI and API definitions, use `raw: false`.
   * Default: `true`.
   */
  ui?: boolean;

  /**
   * If `true`, raw definitions for all formats will be served.
   * Alternatively, you can pass an array to specify the formats to be served, e.g., `raw: ['json']` to serve only JSON definitions.
   * If set to `false` or an empty array, no definitions (JSON or YAML) will be served.
   * Use this option to control the availability of Swagger-related endpoints.
   * Default: `true`.
   */
  raw?: boolean | Array<'json' | 'yaml'>;

  /**
   * Url point the API definition to load in Swagger UI.
   */
  swaggerUrl?: string;

  /**
   * Path of the JSON API definition to serve.
   * Default: `<path>-json`.
   */
  jsonDocumentUrl?: string;

  /**
   * Path of the YAML API definition to serve.
   * Default: `<path>-yaml`.
   */
  yamlDocumentUrl?: string;

  /**
   * Hook allowing to alter the OpenAPI document before being served.
   * It's called after the document is generated and before it is served as JSON & YAML.
   * The hook can return either a plain `OpenAPIObject` or a `Promise<OpenAPIObject>`.
   */
  patchDocumentOnRequest?: <TRequest = any, TResponse = any>(
    req: TRequest,
    res: TResponse,
    document: OpenAPIObject
  ) => OpenAPIObject | Promise<OpenAPIObject>;

  /**
   * If `true`, the selector of OpenAPI definitions is displayed in the Swagger UI interface.
   * Default: `false`.
   */
  explorer?: boolean;

  /**
   * Additional Swagger UI options
   */
  swaggerOptions?: SwaggerUiOptions;

  /**
   * Custom CSS styles to inject in Swagger UI page.
   */
  customCss?: string;

  /**
   * URL(s) of a custom CSS stylesheet to load in Swagger UI page.
   */
  customCssUrl?: string | string[];

  /**
   * URL(s) of custom JavaScript files to load in Swagger UI page.
   */
  customJs?: string | string[];

  /**
   * Custom JavaScript scripts to load in Swagger UI page.
   */
  customJsStr?: string | string[];

  /**
   * Custom favicon for Swagger UI page.
   */
  customfavIcon?: string;

  /**
   * Custom title for Swagger UI page.
   */
  customSiteTitle?: string;

  /**
   * File system path (ex: ./node_modules/swagger-ui-dist) containing static Swagger UI assets.
   */
  customSwaggerUiPath?: string;

  /**
   * @deprecated This property has no effect.
   */
  validatorUrl?: string;

  /**
   * @deprecated This property has no effect.
   */
  url?: string;

  /**
   * @deprecated This property has no effect.
   */
  urls?: Record<'url' | 'name', string>[];
}
```

> info **Petunjuk** `ui` dan `raw` adalah opsi yang independen. Menonaktifkan Swagger UI (`ui: false`) tidak menonaktifkan definisi API (JSON/YAML). Sebaliknya, menonaktifkan definisi API (`raw: []`) tidak menonaktifkan Swagger UI.
>
> Sebagai contoh, konfigurasi berikut menonaktifkan Swagger UI tetapi tetap membuat definisi API JSON tersedia:
>
> ```typescript
> const options: SwaggerCustomOptions = {
>   ui: false, // Swagger UI is disabled
>   raw: ['json'], // JSON API definition is still accessible (YAML is disabled)
> };
> SwaggerModule.setup('api', app, documentFactory, options);
> ```
>
> Dalam kasus ini, `http://localhost:3000/api-json` tetap dapat diakses, tetapi `http://localhost:3000/api` (Swagger UI) tidak dapat diakses.

#### Contoh

Contoh yang dapat dijalankan tersedia di [repositori Nest](https://github.com/nestjs/nest/tree/master/sample/11-swagger).
