### Plugin CLI

Sistem metadata reflection [TypeScript](https://www.typescriptlang.org/docs/handbook/decorators.html) memiliki beberapa keterbatasan. Misalnya, sistem ini tidak dapat menentukan property apa saja yang dimiliki sebuah class, atau apakah suatu property bersifat opsional atau wajib. Namun, beberapa keterbatasan ini dapat diatasi pada waktu kompilasi. Nest menyediakan plugin yang meningkatkan proses kompilasi TypeScript untuk mengurangi jumlah kode boilerplate yang diperlukan.

> info **Petunjuk** Plugin ini bersifat **opt-in**. Jika Anda mau, Anda dapat mendeklarasikan semua decorator secara manual, atau hanya decorator tertentu di tempat yang Anda perlukan.

#### Ringkasan

Plugin Swagger secara otomatis:

- menganotasi semua property DTO dengan `@ApiProperty()`, kecuali `@ApiHideProperty()` digunakan
- menetapkan property `required` bergantung pada tanda tanya (misalnya, `name?: string` menetapkan `required: false`)
- menetapkan property `type` atau `enum` bergantung pada tipenya (array juga didukung)
- menetapkan property `default` berdasarkan nilai default yang diberikan
- menetapkan beberapa aturan validasi berdasarkan decorator `class-validator` (jika `classValidatorShim` ditetapkan ke `true`)
- menambahkan decorator response ke setiap endpoint dengan status dan `type` (model response) yang tepat
- menghasilkan deskripsi untuk property dan endpoint berdasarkan komentar (jika `introspectComments` ditetapkan ke `true`)
- menghasilkan contoh nilai untuk property berdasarkan komentar (jika `introspectComments` ditetapkan ke `true`)

Agar plugin dapat menganalisis file DTO, nama filenya **harus memiliki** salah satu akhiran berikut: `['.dto.ts', '.entity.ts']` (misalnya, `create-user.dto.ts`).

Jika Anda menggunakan akhiran yang berbeda, sesuaikan perilaku plugin dengan opsi `dtoFileNameSuffix` (lihat di bawah).

Tanpa plugin, menyediakan pengalaman interaktif dengan Swagger UI berarti menduplikasi banyak kode untuk memberi tahu package bagaimana model/komponen Anda harus dideklarasikan dalam spesifikasi. Misalnya, Anda dapat mendefinisikan class `CreateUserDto` sederhana sebagai berikut:

```typescript
export class CreateUserDto {
  @ApiProperty()
  email: string;

  @ApiProperty()
  password: string;

  @ApiProperty({ enum: RoleEnum, default: [], isArray: true })
  roles: RoleEnum[] = [];

  @ApiProperty({ required: false, default: true })
  isEnabled?: boolean = true;
}
```

Meskipun tidak menjadi masalah besar pada proyek berukuran menengah, hal ini menjadi bertele-tele dan sulit dipelihara ketika Anda memiliki banyak class.

Dengan [plugin Swagger diaktifkan](/openapi/cli-plugin#menggunakan-plugin-cli), Anda dapat mendeklarasikan class di atas tanpa decorator apa pun:

```typescript
export class CreateUserDto {
  email: string;
  password: string;
  roles: RoleEnum[] = [];
  isEnabled?: boolean = true;
}
```

> info **Catatan** Plugin Swagger menurunkan anotasi `@ApiProperty()` dari tipe TypeScript dan decorator `class-validator`, yang mendeskripsikan API Anda di dokumentasi Swagger UI yang dihasilkan. Namun, validasi runtime tetap ditangani oleh decorator `class-validator`, sehingga Anda harus tetap menggunakan validator seperti `IsEmail()`, `IsNumber()`, dll.

Dengan kata lain, jika Anda mengandalkan anotasi otomatis untuk dokumentasi dan tetap menginginkan validasi runtime, Anda tetap memerlukan decorator `class-validator`.

> info **Petunjuk** Ketika Anda menggunakan [utilitas mapped type](/openapi/mapped-types) (seperti `PartialType`) di DTO, imporlah dari `@nestjs/swagger` alih-alih `@nestjs/mapped-types` agar plugin dapat mengenali schema tersebut.

Plugin ini menambahkan decorator yang sesuai secara langsung (on the fly), berdasarkan **Abstract Syntax Tree**, sehingga Anda tidak perlu menyebarkan decorator `@ApiProperty()` di seluruh kode.

> info **Petunjuk** Plugin ini menghasilkan property Swagger yang belum ada. Untuk menimpanya, tetapkan secara eksplisit melalui `@ApiProperty()`.

#### Introspeksi komentar

Dengan fitur introspeksi komentar diaktifkan, plugin CLI menghasilkan deskripsi dan nilai contoh untuk property berdasarkan komentar.

Sebagai contoh, perhatikan property `roles`:

```typescript
/**
 * A list of user's roles
 * @example ['admin']
 */
@ApiProperty({
  description: `A list of user's roles`,
  example: ['admin'],
})
roles: RoleEnum[] = [];
```

Anda harus menduplikasi baik deskripsi maupun nilai contohnya. Dengan `introspectComments` diaktifkan, plugin CLI mengekstrak komentar ini dan menyediakan deskripsi (serta contoh, jika didefinisikan) untuk property secara otomatis. Property di atas kemudian dapat dideklarasikan sebagai berikut:

```typescript
/**
 * A list of user's roles
 * @example ['admin']
 */
roles: RoleEnum[] = [];
```

Opsi plugin `dtoKeyOfComment` dan `controllerKeyOfComment` masing-masing menyesuaikan bagaimana plugin menetapkan nilai komentar ke decorator `ApiProperty` dan `ApiOperation`. Lihat contoh di bawah ini:

```typescript
export class SomeController {
  /**
   * Create some resource
   */
  @Post()
  create() {}
}
```

Ini setara dengan hal berikut:

```typescript
@ApiOperation({ summary: "Create some resource" })
```

> info **Petunjuk** Untuk model, logika yang sama berlaku, tetapi menggunakan decorator `ApiProperty`.

Untuk controller, Anda tidak hanya dapat menyediakan ringkasan, tetapi juga deskripsi (remarks), tag (seperti `@deprecated`), dan contoh response, seperti ini:

```ts
/**
 * Create a new cat
 *
 * @remarks This operation allows you to create a new cat.
 *
 * @deprecated
 * @throws {500} Something went wrong.
 * @throws {400} Bad Request.
 */
@Post()
async create(): Promise<Cat> {}
```

Mulai `@nestjs/swagger` v12, plugin (dengan `introspectComments` diaktifkan) juga mengambil tag `@param`, sehingga deskripsi parameter route dapat berasal dari komentar dokumentasi yang sama:

```ts
/**
 * List cats
 *
 * @param breed Filter results by breed
 * @param limit Maximum number of results to return
 */
@Get()
findAll(@Query('breed') breed?: string, @Query('limit') limit?: number) {}
```

Plugin menambahkan `description` ke `@ApiQuery()` yang sudah dibuat untuk parameter `@Query()` opsional, menghasilkan `@ApiQuery({{ '{' }} name, description &#125;)` untuk parameter query wajib yang terdokumentasi, dan menghasilkan `@ApiParam({{ '{' }} name, description &#125;)` untuk parameter `@Param()` yang terdokumentasi.

Deskripsi dicocokkan berdasarkan **nama variabel**, yaitu apa yang didokumentasikan oleh `@param`. Jadi `@Query('order_by') orderBy: string` didokumentasikan sebagai `@param orderBy ...`, bukan `@param order_by ...`. Decorator `@ApiQuery()` / `@ApiParam()` eksplisit selalu diprioritaskan dan tidak pernah ditimpa.

#### Menggunakan plugin CLI

Untuk mengaktifkan plugin, buka `nest-cli.json` (jika Anda menggunakan [Nest CLI](/cli/overview)) dan tambahkan konfigurasi `plugins` berikut:

```javascript
{
  "collection": "@nestjs/schematics",
  "sourceRoot": "src",
  "compilerOptions": {
    "plugins": ["@nestjs/swagger"]
  }
}
```

Gunakan property `options` untuk menyesuaikan perilaku plugin:

```javascript
{
  "collection": "@nestjs/schematics",
  "sourceRoot": "src",
  "compilerOptions": {
    "plugins": [
      {
        "name": "@nestjs/swagger",
        "options": {
          "classValidatorShim": false,
          "introspectComments": true,
          "skipAutoHttpCode": true
        }
      }
    ]
  }
}
```

Property `options` menerima opsi berikut (antara lain):

```typescript
export interface PluginOptions {
  dtoFileNameSuffix?: string | string[];
  controllerFileNameSuffix?: string | string[];
  classValidatorShim?: boolean;
  classTransformerShim?: boolean | 'exclusive';
  dtoKeyOfComment?: string;
  controllerKeyOfComment?: string;
  introspectComments?: boolean;
  skipAutoHttpCode?: boolean;
  skipDefaultValues?: boolean;
  autoFillEnumName?: boolean;
  esmCompatible?: boolean;
}
```

<table>
  <tr>
    <th>Opsi</th>
    <th>Default</th>
    <th>Deskripsi</th>
  </tr>
  <tr>
    <td><code>dtoFileNameSuffix</code></td>
    <td><code>['.dto.ts', '.entity.ts']</code></td>
    <td>Akhiran berkas DTO (Data Transfer Object)</td>
  </tr>
  <tr>
    <td><code>controllerFileNameSuffix</code></td>
    <td><code>['.controller.ts']</code></td>
    <td>Akhiran berkas controller</td>
  </tr>
  <tr>
    <td><code>classValidatorShim</code></td>
    <td><code>true</code></td>
    <td>Jika diatur ke <code>true</code>, plugin menggunakan ulang decorator validasi <code>class-validator</code> (mis., <code>@Max(10)</code> menambahkan <code>max: 10</code> ke definisi schema)</td>
  </tr>
  <tr>
    <td><code>classTransformerShim</code></td>
    <td><code>false</code></td>
    <td>Jika diatur ke <code>true</code>, plugin melewati property yang diberi decorator <code>@Exclude()</code> dari <code>class-transformer</code>. Jika diatur ke <code>'exclusive'</code>, plugin hanya mendokumentasikan property yang diberi decorator <code>@Expose()</code> atau <code>@ApiProperty()</code></td>
  </tr>
  <tr>
    <td><code>dtoKeyOfComment</code></td>
    <td><code>'description'</code></td>
    <td>Key property untuk menetapkan teks komentar pada <code>ApiProperty</code>.</td>
  </tr>
  <tr>
    <td><code>controllerKeyOfComment</code></td>
    <td><code>'summary'</code></td>
    <td>Key property untuk menetapkan teks komentar pada <code>ApiOperation</code>.</td>
  </tr>
  <tr>
    <td><code>introspectComments</code></td>
    <td><code>false</code></td>
    <td>Jika diatur ke <code>true</code>, plugin menghasilkan deskripsi dan nilai contoh untuk property berdasarkan komentar</td>
  </tr>
  <tr>
    <td><code>skipAutoHttpCode</code></td>
    <td><code>false</code></td>
    <td>Menonaktifkan penambahan otomatis <code>@HttpCode()</code> di controller</td>
  </tr>
  <tr>
    <td><code>skipDefaultValues</code></td>
    <td><code>false</code></td>
    <td>Jika diatur ke <code>true</code>, plugin tidak menetapkan property <code>default</code> dari inisialisasi property</td>
  </tr>
  <tr>
    <td><code>autoFillEnumName</code></td>
    <td><code>false</code></td>
    <td>Jika diatur ke <code>true</code>, plugin menetapkan <code>enumName</code> ke nama tipe enum untuk property enum yang tidak mendeklarasikannya</td>
  </tr>
  <tr>
    <td><code>esmCompatible</code></td>
    <td>Dideteksi per berkas</td>
    <td>Membuat kode yang dihasilkan kompatibel dengan ESM (<code>&#123; "type": "module" &#125;</code>). Jika tidak disertakan, plugin mendeteksi apakah setiap berkas di-emit sebagai ESM dari opsi compiler dan <code>package.json</code> Anda</td>
  </tr>
</table>

Hapus folder `/dist` dan build ulang aplikasi Anda setiap kali memperbarui opsi plugin.

Jika Anda tidak menggunakan CLI tetapi memiliki konfigurasi `webpack` kustom, Anda dapat menggunakan plugin ini bersama `ts-loader`:

```javascript
getCustomTransformers: (program: any) => ({
  before: [require('@nestjs/swagger/plugin').before({}, program)]
}),
```

#### Builder SWC

Untuk konfigurasi standar (non-monorepo), penggunaan plugin CLI dengan builder SWC memerlukan pemeriksaan tipe diaktifkan, sebagaimana dijelaskan dalam [resep SWC](/recipes/swc#pengecekan-tipe).

```bash
$ nest start -b swc --type-check
```

Untuk konfigurasi monorepo, ikuti instruksi [monorepo dan plugin CLI](/recipes/swc#monorepo-dan-plugin-cli) untuk membuat berkas `generate-metadata.ts`, lalu jalankan:

```bash
$ npx ts-node src/generate-metadata.ts
# OR npx ts-node apps/{YOUR_APP}/src/generate-metadata.ts
```

Kemudian muat berkas metadata yang telah diserialisasi dengan method `SwaggerModule#loadPluginMetadata()`, seperti yang ditunjukkan di bawah ini:

```typescript
import metadata from './metadata.js'; // <-- file auto-generated by the "PluginMetadataGenerator"

await SwaggerModule.loadPluginMetadata(metadata); // <-- here
const document = SwaggerModule.createDocument(app, config);
```

#### Integrasi dengan `ts-jest` (tes e2e)

Untuk menjalankan tes e2e, `ts-jest` mengompilasi berkas kode sumber Anda secara langsung di memori. Artinya, ia tidak menggunakan compiler Nest CLI, dan tidak menerapkan plugin apa pun atau melakukan transformasi AST.

Untuk mengaktifkan plugin, buat berkas berikut di direktori tes e2e Anda:

```javascript
const transformer = require('@nestjs/swagger/plugin');

module.exports.name = 'nestjs-swagger-transformer';
// you should change the version number anytime you change the configuration below - otherwise, jest will not detect changes
module.exports.version = 1;

module.exports.factory = (cs) => {
  return transformer.before(
    {
      // @nestjs/swagger/plugin options (can be empty)
    },
    cs.program, // "cs.tsCompiler.program" for older versions of Jest (<= v27)
  );
};
```

Setelah ini dibuat, impor AST transformer ke dalam berkas konfigurasi `jest` Anda. Secara default (pada aplikasi awal), berkas konfigurasi tes e2e terletak di folder `test` dan bernama `jest-e2e.json`.

Jika Anda menggunakan `jest@<29`, gunakan potongan kode di bawah ini:

```json
{
  ... // other configuration
  "globals": {
    "ts-jest": {
      "astTransformers": {
        "before": ["<path to the file created above>"]
      }
    }
  }
}
```

Jika Anda menggunakan `jest@^29`, gunakan potongan kode di bawah ini sebagai gantinya, karena pendekatan sebelumnya sudah deprecated:

```json
{
  ... // other configuration
  "transform": {
    "^.+\\.(t|j)s$": [
      "ts-jest",
      {
        "astTransformers": {
          "before": ["<path to the file created above>"]
        }
      }
    ]
  }
}
```

#### Pemecahan masalah `jest` (tes e2e)

Jika `jest` tampaknya tidak mendeteksi perubahan konfigurasi Anda, Jest mungkin telah menyimpan hasil build di **cache**. Untuk menerapkan konfigurasi baru, bersihkan direktori cache Jest dengan menjalankan perintah berikut di folder proyek NestJS Anda:

```bash
$ npx jest --clearCache
```

Jika pembersihan cache otomatis gagal, hapus folder cache secara manual dengan perintah berikut:

```bash
# Find jest cache directory (usually /tmp/jest_rs)
# by running the following command in your NestJS project root
$ npx jest --showConfig | grep cache
# ex result:
#   "cache": true,
#   "cacheDirectory": "/tmp/jest_rs"

# Remove or empty the Jest cache directory
$ rm -rf  <cacheDirectory value>
# ex:
# rm -rf /tmp/jest_rs
```
