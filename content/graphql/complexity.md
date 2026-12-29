### Kompleksitas

> warning **Peringatan** Bab ini hanya berlaku untuk pendekatan code first.

Kompleksitas query memungkinkan Anda menentukan seberapa kompleks field tertentu, dan membatasi query dengan **kompleksitas maksimum**. Idenya adalah menyatakan kompleksitas setiap field sebagai angka. Nilai default yang umum adalah memberi setiap field kompleksitas `1`. Anda juga dapat menyesuaikan cara kompleksitas query GraphQL dihitung dengan complexity estimator. Complexity estimator adalah fungsi yang menghitung kompleksitas sebuah field. Anda dapat menambahkan sejumlah estimator ke dalam aturan, dan semuanya akan dijalankan satu per satu. Estimator pertama yang mengembalikan nilai numerik menentukan kompleksitas field tersebut.

Package `@nestjs/graphql` terintegrasi dengan tool seperti [graphql-query-complexity](https://github.com/slicknode/graphql-query-complexity), yang menyediakan solusi berbasis analisis biaya (cost analysis). Dengan library ini, Anda dapat menolak query yang terlalu mahal untuk dieksekusi.

#### Instalasi

Untuk memulai, instal dependency yang diperlukan:

```bash
$ npm install --save graphql-query-complexity
```

#### Memulai

Setelah instalasi selesai, definisikan class `ComplexityPlugin`:

```typescript
import { GraphQLSchemaHost } from '@nestjs/graphql';
import { Plugin } from '@nestjs/apollo';
import {
  ApolloServerPlugin,
  BaseContext,
  GraphQLRequestListener,
} from '@apollo/server';
import { GraphQLError } from 'graphql';
import {
  fieldExtensionsEstimator,
  getComplexity,
  simpleEstimator,
} from 'graphql-query-complexity';

@Plugin()
export class ComplexityPlugin implements ApolloServerPlugin {
  constructor(private gqlSchemaHost: GraphQLSchemaHost) {}

  async requestDidStart(): Promise<GraphQLRequestListener<BaseContext>> {
    const maxComplexity = 20;
    const { schema } = this.gqlSchemaHost;

    return {
      async didResolveOperation({ request, document }) {
        const complexity = getComplexity({
          schema,
          operationName: request.operationName,
          query: document,
          variables: request.variables,
          estimators: [
            fieldExtensionsEstimator(),
            simpleEstimator({ defaultComplexity: 1 }),
          ],
        });
        if (complexity > maxComplexity) {
          throw new GraphQLError(
            `Query is too complex: ${complexity}. Maximum allowed complexity: ${maxComplexity}`,
          );
        }
        console.log('Query Complexity:', complexity);
      },
    };
  }
}
```

Untuk tujuan demonstrasi, kompleksitas maksimum yang diizinkan diatur ke `20`. Contoh di atas menggunakan dua estimator, `fieldExtensionsEstimator` dan `simpleEstimator`:

- `fieldExtensionsEstimator`: mengekstrak nilai kompleksitas yang didefinisikan untuk setiap field pada schema Anda (melalui `extensions` field tersebut)
- `simpleEstimator`: mengembalikan kompleksitas tetap untuk setiap field (digunakan sebagai fallback untuk field tanpa kompleksitas yang didefinisikan)

> info **Petunjuk** Ingatlah untuk menambahkan class ini ke array `providers` milik sebuah module.

#### Kompleksitas tingkat field

Dengan plugin ini terpasang, Anda dapat menentukan kompleksitas field mana pun dengan menentukan property `complexity` pada objek opsi yang diteruskan ke decorator `@Field()`:

```typescript
@Field({ complexity: 3 })
title: string;
```

Sebagai alternatif, Anda dapat mendefinisikan fungsi estimator:

```typescript
@Field({ complexity: (options: ComplexityEstimatorArgs) => ... })
title: string;
```

#### Kompleksitas tingkat Query/Mutation

Decorator `@Query()` dan `@Mutation()` juga menerima property `complexity` pada objek opsinya:

```typescript
@Query(() => [Item], {
  complexity: (options: ComplexityEstimatorArgs) =>
    options.args.count * options.childComplexity,
})
items(@Args('count') count: number) {
  return this.itemsService.getItems({ count });
}
```
