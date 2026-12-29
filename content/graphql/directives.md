### Direktif

Sebuah direktif dapat dilampirkan pada sebuah field atau penyertaan fragment, dan dapat memengaruhi eksekusi query dengan cara apa pun yang diinginkan server (lihat [direktif](https://graphql.org/learn/queries/#directives) pada dokumentasi GraphQL). Spesifikasi GraphQL menyediakan beberapa direktif bawaan:

- `@include(if: Boolean)`: sertakan field ini dalam hasil hanya jika argumennya bernilai `true`
- `@skip(if: Boolean)`: lewati field ini jika argumennya bernilai `true`
- `@deprecated(reason: String)`: tandai field sebagai sudah usang (deprecated), beserta sebuah pesan

Direktif adalah sebuah identifier yang diawali karakter `@`, secara opsional diikuti oleh daftar argumen bernama. Direktif dapat muncul setelah hampir setiap elemen dalam bahasa query dan schema GraphQL.

#### Direktif kustom

Untuk mendefinisikan apa yang terjadi ketika Apollo atau Mercurius menemukan direktif Anda, buat sebuah fungsi transformer. Fungsi ini menggunakan fungsi `mapSchema` untuk melakukan iterasi melalui berbagai lokasi di schema Anda (definisi field, definisi tipe, dll.) dan menerapkan transformasi yang sesuai.

```typescript
import { getDirective, MapperKind, mapSchema } from '@graphql-tools/utils';
import { defaultFieldResolver, GraphQLSchema } from 'graphql';

export function upperDirectiveTransformer(
  schema: GraphQLSchema,
  directiveName: string,
) {
  return mapSchema(schema, {
    [MapperKind.OBJECT_FIELD]: (fieldConfig) => {
      const upperDirective = getDirective(
        schema,
        fieldConfig,
        directiveName,
      )?.[0];

      if (upperDirective) {
        const { resolve = defaultFieldResolver } = fieldConfig;

        // Replace the original resolver with a function that *first* calls
        // the original resolver, then converts its result to upper case
        fieldConfig.resolve = async function (source, args, context, info) {
          const result = await resolve(source, args, context, info);
          if (typeof result === 'string') {
            return result.toUpperCase();
          }
          return result;
        };
        return fieldConfig;
      }
    },
  });
}
```

Selanjutnya, terapkan fungsi `upperDirectiveTransformer` di dalam method `GraphQLModule#forRoot()` menggunakan opsi `transformSchema`:

```typescript
GraphQLModule.forRoot({
  // ...
  transformSchema: (schema) => upperDirectiveTransformer(schema, 'upper'),
});
```

Setelah didaftarkan, direktif `@upper` dapat digunakan di schema Anda. Cara Anda menerapkan direktif tersebut bergantung pada pendekatan yang Anda gunakan (code first atau schema first).

#### Code first

Pada pendekatan code first, gunakan decorator `@Directive()` untuk menerapkan direktif:

```typescript
@Directive('@upper')
@Field()
title: string;
```

> info **Petunjuk** Decorator `@Directive()` diekspor dari package `@nestjs/graphql`.

Direktif dapat diterapkan pada field, field resolver, tipe input dan objek, serta query, mutation, dan subscription. Contoh berikut menerapkan sebuah direktif pada tingkat query handler:

```typescript
@Directive('@deprecated(reason: "This query will be removed in the next version")')
@Query(() => Author, { name: 'author' })
async getAuthor(@Args({ name: 'id', type: () => Int }) id: number) {
  return this.authorsService.findOneById(id);
}
```

> warning **Peringatan** Direktif yang diterapkan melalui decorator `@Directive()` tidak tercermin dalam file definisi schema yang dihasilkan.

Terakhir, deklarasikan direktif di dalam konfigurasi `GraphQLModule`:

```typescript
GraphQLModule.forRoot({
  // ...,
  transformSchema: schema => upperDirectiveTransformer(schema, 'upper'),
  buildSchemaOptions: {
    directives: [
      new GraphQLDirective({
        name: 'upper',
        locations: [DirectiveLocation.FIELD_DEFINITION],
      }),
    ],
  },
}),
```

> info **Petunjuk** Baik `GraphQLDirective` maupun `DirectiveLocation` diekspor dari package `graphql`.

#### Schema first

Pada pendekatan schema first, terapkan direktif secara langsung di dalam SDL:

```graphql
directive @upper on FIELD_DEFINITION

type Post {
  id: Int!
  title: String! @upper
  votes: Int
}
```
