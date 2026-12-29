### Plugin CLI

> warning **Peringatan** Bab ini hanya berlaku untuk pendekatan code first.

Sistem refleksi metadata TypeScript memiliki beberapa keterbatasan yang membuatnya tidak mungkin, misalnya, menentukan property apa saja yang dimiliki sebuah class, atau apakah suatu property bersifat opsional atau wajib. Namun, beberapa kendala ini dapat diatasi pada waktu kompilasi (compile time). Nest menyediakan plugin yang menyempurnakan proses kompilasi TypeScript untuk mengurangi jumlah kode boilerplate yang diperlukan.

> info **Petunjuk** Plugin ini bersifat **opt-in**. Jika Anda lebih suka, Anda dapat mendeklarasikan semua decorator secara manual, atau hanya decorator tertentu di tempat yang Anda perlukan.

#### Ringkasan

Plugin GraphQL secara otomatis melakukan hal berikut:

- menganotasi semua property dari class input object, object type, dan args dengan `@Field`, kecuali `@HideField` digunakan
- mengatur property `nullable` bergantung pada tanda tanya (misalnya, `name?: string` mengatur `nullable: true`)
- mengatur property `type` bergantung pada tipenya (array juga didukung)
- menghasilkan deskripsi untuk property berdasarkan komentar (jika `introspectComments` diatur ke `true`)

Nama file Anda **harus memiliki** salah satu akhiran berikut agar dianalisis oleh plugin: `['.input.ts', '.args.ts', '.entity.ts', '.model.ts']` (misalnya, `author.entity.ts`). Jika Anda menggunakan akhiran yang berbeda, sesuaikan perilaku plugin dengan opsi `typeFileNameSuffix` (lihat di bawah).

Dengan apa yang telah kita bahas sejauh ini, Anda harus menduplikasi banyak kode untuk memberi tahu package bagaimana tipe Anda harus dideklarasikan di GraphQL. Misalnya, Anda dapat mendefinisikan class `Author` sebagai berikut:

```typescript
@@filename(authors/models/author.model)
@ObjectType()
export class Author {
  @Field(type => ID)
  id: number;

  @Field({ nullable: true })
  firstName?: string;

  @Field({ nullable: true })
  lastName?: string;

  @Field(type => [Post])
  posts: Post[];
}
```

Meskipun hal ini bukan masalah besar pada proyek berukuran menengah, hal ini menjadi bertele-tele dan sulit dipelihara begitu Anda memiliki banyak class.

Dengan plugin GraphQL yang diaktifkan, definisi class di atas dapat dideklarasikan sebagai berikut:

```typescript
@@filename(authors/models/author.model)
@ObjectType()
export class Author {
  @Field(type => ID)
  id: number;
  firstName?: string;
  lastName?: string;
  posts: Post[];
}
```

Plugin menambahkan decorator yang sesuai secara langsung (on the fly) berdasarkan **Abstract Syntax Tree**, sehingga Anda tidak perlu menyebarkan decorator `@Field` di seluruh kode.

> info **Petunjuk** Plugin secara otomatis menghasilkan property GraphQL yang belum ada. Jika Anda perlu menimpanya, atur secara eksplisit dengan `@Field()`.

#### Introspeksi komentar

Dengan fitur introspeksi komentar diaktifkan, plugin CLI menghasilkan deskripsi untuk field berdasarkan komentar.

Sebagai contoh, perhatikan property `roles`:

```typescript
/**
 * A list of user's roles
 */
@Field(() => [String], {
  description: `A list of user's roles`
})
roles: string[];
```

Di sini, Anda harus menduplikasi deskripsi. Dengan `introspectComments` diaktifkan, plugin CLI mengekstrak komentar ini dan secara otomatis menyediakan deskripsi untuk property. Field di atas kemudian dapat dideklarasikan sebagai berikut:

```typescript
/**
 * A list of user's roles
 */
roles: string[];
```

#### Menggunakan plugin CLI

Untuk mengaktifkan plugin, buka `nest-cli.json` (jika Anda menggunakan [Nest CLI](/cli/overview)) dan tambahkan konfigurasi `plugins` berikut:

```javascript
{
  "collection": "@nestjs/schematics",
  "sourceRoot": "src",
  "compilerOptions": {
    "plugins": ["@nestjs/graphql"]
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
        "name": "@nestjs/graphql",
        "options": {
          "typeFileNameSuffix": [".input.ts", ".args.ts"],
          "introspectComments": true
        }
      }
    ]
  }
}

```

Property `options` menerima opsi berikut:

```typescript
export interface PluginOptions {
  typeFileNameSuffix?: string | string[];
  introspectComments?: boolean;
  esmCompatible?: boolean;
  debug?: boolean;
}
```

<table>
  <tr>
    <th>Opsi</th>
    <th>Default</th>
    <th>Deskripsi</th>
  </tr>
  <tr>
    <td><code>typeFileNameSuffix</code></td>
    <td><code>['.input.ts', '.args.ts', '.entity.ts', '.model.ts']</code></td>
    <td>Akhiran file yang berisi tipe GraphQL</td>
  </tr>
  <tr>
    <td><code>introspectComments</code></td>
    <td><code>false</code></td>
    <td>Jika diatur ke <code>true</code>, plugin menghasilkan deskripsi untuk property berdasarkan komentar</td>
  </tr>
  <tr>
    <td><code>esmCompatible</code></td>
    <td>Disimpulkan dari format module setiap file</td>
    <td>Jika diatur ke <code>true</code>, plugin mengeluarkan kode yang kompatibel dengan ESM (tanpa pemanggilan <code>require()</code>, dan ekstensi output ditambahkan ke impor relatif).</td>
  </tr>
  <tr>
    <td><code>debug</code></td>
    <td><code>false</code></td>
    <td>Jika diatur ke <code>true</code>, plugin mencatat pesan diagnostik (misalnya, ketika menemukan tipe yang tidak dieksport)</td>
  </tr>
</table>

Jika Anda tidak menggunakan CLI dan memiliki konfigurasi `webpack` kustom sebagai gantinya, Anda dapat menggunakan plugin ini bersama dengan `ts-loader`:

```javascript
getCustomTransformers: (program) => ({
  before: [require('@nestjs/graphql/plugin').before({}, program)]
}),
```

#### SWC builder

Untuk pengaturan standar (non-monorepo), penggunaan plugin CLI dengan SWC builder mengharuskan pemeriksaan tipe (type checking) diaktifkan, seperti yang dijelaskan dalam [pemeriksaan tipe SWC](/recipes/swc#pengecekan-tipe).

```bash
$ nest start -b swc --type-check
```

Untuk pengaturan monorepo, ikuti petunjuk di [monorepo dan plugin CLI](/recipes/swc#monorepo-dan-plugin-cli).

```bash
$ npx ts-node src/generate-metadata.ts
# OR npx ts-node apps/{YOUR_APP}/src/generate-metadata.ts
```

Kemudian, muat file metadata yang telah di-serialize dalam konfigurasi `GraphQLModule`, seperti yang ditunjukkan di bawah ini:

```typescript
import metadata from './metadata.js'; // <-- file auto-generated by the "PluginMetadataGenerator"

GraphQLModule.forRoot<...>({
  ..., // other options
  metadata,
}),
```

#### Integrasi dengan `ts-jest` (pengujian e2e)

Saat Anda menjalankan pengujian e2e dengan plugin ini diaktifkan, Anda mungkin mengalami masalah saat mengompilasi schema. Misalnya, salah satu error yang paling umum adalah:

```json
Object type <name> must define one or more fields.
```

Hal ini terjadi karena konfigurasi `jest` tidak mengimpor plugin `@nestjs/graphql/plugin` di mana pun.

Untuk memperbaikinya, buat file berikut di direktori pengujian e2e Anda:

```javascript
const transformer = require('@nestjs/graphql/plugin');

module.exports.name = 'nestjs-graphql-transformer';
// you should change the version number anytime you change the configuration below - otherwise, jest will not detect changes
module.exports.version = 1;

module.exports.factory = (cs) => {
  return transformer.before(
    {
      // @nestjs/graphql/plugin options (can be empty)
    },
    cs.program, // "cs.tsCompiler.program" for older versions of Jest (<= v27)
  );
};
```

Setelah itu, impor transformer AST dalam file konfigurasi `jest` Anda. Secara default (pada aplikasi starter), file konfigurasi pengujian e2e terletak di folder `test` dan bernama `jest-e2e.json`.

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

Jika Anda menggunakan `jest@^29` atau yang lebih baru, gunakan potongan kode di bawah ini sebagai gantinya, karena pendekatan sebelumnya sudah deprecated.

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
