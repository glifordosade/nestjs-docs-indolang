### Menghasilkan SDL

> warning **Peringatan** Bab ini hanya berlaku untuk pendekatan code first.

Untuk menghasilkan schema SDL GraphQL secara manual (yaitu, tanpa menjalankan aplikasi, terhubung ke basis data, menghubungkan resolver, dll.), gunakan `GraphQLSchemaBuilderModule`:

```typescript
async function generateSchema() {
  const app = await NestFactory.create(GraphQLSchemaBuilderModule);
  await app.init();

  const gqlSchemaFactory = app.get(GraphQLSchemaFactory);
  const schema = await gqlSchemaFactory.create([RecipesResolver]);
  console.log(printSchema(schema));
}
```

> info **Petunjuk** `GraphQLSchemaBuilderModule` dan `GraphQLSchemaFactory` diimpor dari package `@nestjs/graphql`. Fungsi `printSchema` diimpor dari package `graphql`.

#### Penggunaan

Method `gqlSchemaFactory.create()` menerima sebuah array referensi class resolver. Contohnya:

```typescript
const schema = await gqlSchemaFactory.create([
  RecipesResolver,
  AuthorsResolver,
  PostsResolver,
]);
```

Method ini juga menerima argumen kedua opsional berupa array class scalar:

```typescript
const schema = await gqlSchemaFactory.create(
  [RecipesResolver, AuthorsResolver, PostsResolver],
  [DurationScalar, DateScalar],
);
```

Terakhir, Anda dapat meneruskan objek opsi (`BuildSchemaOptions` yang sama yang diterima oleh property `buildSchemaOptions` dari konfigurasi `GraphQLModule`):

```typescript
const schema = await gqlSchemaFactory.create([RecipesResolver], {
  skipCheck: true,
  orphanedTypes: [],
});
```

- `skipCheck`: lewati validasi schema; boolean, nilai bawaan `false`
- `orphanedTypes`: array class yang akan dihasilkan meskipun tidak direferensikan secara eksplisit (yaitu, bukan bagian dari object graph). Biasanya, class yang dideklarasikan tetapi tidak direferensikan di mana pun dalam graph akan diabaikan.

#### Federation

`GraphQLSchemaFactory` membangun schema GraphQL biasa: ia tidak tahu apa-apa tentang Apollo Federation. Untuk mendapatkan SDL dari subgraph [terfederasi](/graphql/federation) code first (misalnya, untuk meneruskannya ke `rover subgraph check` atau `rover supergraph compose`), cetak dengan `printSubgraphSchema` dari `@apollo/subgraph` alih-alih `printSchema`, sehingga directive seperti `@key`, `@shareable`, atau `@external` tetap dipertahankan:

```typescript
import { printSubgraphSchema } from '@apollo/subgraph';

async function generateSchema() {
  const app = await NestFactory.create(GraphQLSchemaBuilderModule);
  await app.init();

  const gqlSchemaFactory = app.get(GraphQLSchemaFactory);
  const schema = await gqlSchemaFactory.create([UsersResolver], {
    orphanedTypes: [User],
  });
  console.log(printSubgraphSchema(schema));
}
```

Untuk Federation 2, SDL yang dicetak juga harus menautkan spesifikasi federation, atau ia akan diperlakukan sebagai subgraph Federation 1. Tambahkan `@link` di bagian awal secara manual, dengan mengimpor setiap directive federation yang digunakan tipe Anda:

```typescript
const sdl = `extend schema @link(url: "https://specs.apollo.dev/federation/v2.14", import: ["@key", "@shareable", "@external"])

${printSubgraphSchema(schema)}`;
```

> info **Petunjuk** Tipe entity yang hanya direferensikan melalui `_entities` (misalnya, stub `@extends` yang di-resolve dengan `@ResolveReference()`) tidak dapat dijangkau dari tipe root, jadi teruskan tipe tersebut di `orphanedTypes`. Jika tidak, schema akan dihasilkan tanpa tipe tersebut.
