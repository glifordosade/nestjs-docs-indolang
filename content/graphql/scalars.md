### Scalar

Sebuah tipe objek GraphQL memiliki nama dan field, tetapi pada titik tertentu field-field tersebut harus di-resolve menjadi suatu data konkret. Tipe scalar menyediakan data tersebut: mereka merepresentasikan daun (leaf) dari query (lihat [tipe scalar](https://graphql.org/learn/schema/#scalar-types) di dokumentasi GraphQL). GraphQL menyertakan tipe scalar bawaan berikut: `Int`, `Float`, `String`, `Boolean`, dan `ID`. Selain itu, Anda mungkin perlu mendukung tipe data atomik kustom (misalnya, `Date`).

#### Code first

Pendekatan code first hadir dengan lima scalar, yang tiga di antaranya merupakan alias untuk tipe GraphQL yang sudah ada:

- `ID` (alias untuk `GraphQLID`): pengidentifikasi unik, sering digunakan untuk mengambil ulang sebuah objek atau sebagai kunci untuk cache
- `Int` (alias untuk `GraphQLInt`): bilangan bulat 32-bit bertanda (signed)
- `Float` (alias untuk `GraphQLFloat`): nilai floating-point presisi ganda bertanda (signed)
- `GraphQLISODateTime`: string tanggal-waktu dalam UTC (digunakan secara bawaan untuk merepresentasikan tipe `Date`)
- `GraphQLTimestamp`: bilangan bulat bertanda (signed) yang merepresentasikan tanggal dan waktu sebagai jumlah milidetik sejak awal Unix epoch

Secara bawaan, `GraphQLISODateTime` (misalnya, `2019-12-03T09:54:33Z`) merepresentasikan tipe `Date`. Untuk menggunakan `GraphQLTimestamp` sebagai gantinya, atur property `dateScalarMode` pada objek `buildSchemaOptions` menjadi `'timestamp'`:

```typescript
GraphQLModule.forRoot({
  buildSchemaOptions: {
    dateScalarMode: 'timestamp',
  }
}),
```

Demikian pula, `GraphQLFloat` merepresentasikan tipe `number` secara bawaan. Untuk menggunakan `GraphQLInt` sebagai gantinya, atur property `numberScalarMode` pada objek `buildSchemaOptions` menjadi `'integer'`:

```typescript
GraphQLModule.forRoot({
  buildSchemaOptions: {
    numberScalarMode: 'integer',
  }
}),
```

Anda juga dapat membuat scalar kustom.

#### Menimpa scalar bawaan

Untuk membuat implementasi kustom dari scalar `Date`, buat sebuah class baru:

```typescript
import { Scalar, CustomScalar } from '@nestjs/graphql';
import { Kind, ValueNode } from 'graphql';

@Scalar('Date', () => Date)
export class DateScalar implements CustomScalar<number, Date> {
  description = 'Date custom scalar type';

  parseValue(value: unknown): Date {
    return new Date(value as number); // value from the client
  }

  serialize(value: unknown): number {
    return (value as Date).getTime(); // value sent to the client
  }

  parseLiteral(ast: ValueNode): Date | null {
    if (ast.kind === Kind.INT) {
      return new Date(parseInt(ast.value, 10));
    }
    return null;
  }
}
```

Dengan ini terpasang, daftarkan `DateScalar` sebagai provider:

```typescript
@Module({
  providers: [DateScalar],
})
export class CommonModule {}
```

Sekarang Anda dapat menggunakan tipe `Date` di class Anda:

```typescript
@Field()
creationDate: Date;
```

#### Mengimpor scalar kustom

Untuk menggunakan scalar kustom, impor dan daftarkan sebagai resolver. Untuk tujuan demonstrasi, kita akan menggunakan package `graphql-type-json`, yang mendefinisikan tipe scalar GraphQL `JSON`.

Mulailah dengan menginstal package tersebut:

```bash
$ npm i --save graphql-type-json
```

Setelah package terinstal, teruskan resolver kustom ke method `forRoot()`:

```typescript
import GraphQLJSON from 'graphql-type-json';

@Module({
  imports: [
    GraphQLModule.forRoot({
      resolvers: { JSON: GraphQLJSON },
    }),
  ],
})
export class AppModule {}
```

Sekarang Anda dapat menggunakan tipe `JSON` di class Anda:

```typescript
@Field(() => GraphQLJSON)
info: JSON;
```

Untuk rangkaian scalar siap pakai, lihat package [graphql-scalars](https://www.npmjs.com/package/graphql-scalars).

#### Membuat scalar kustom

Untuk mendefinisikan scalar kustom, buat instance `GraphQLScalarType` baru. Contoh berikut membuat scalar `UUID` kustom:

```typescript
import { GraphQLScalarType, Kind } from 'graphql';

const regex = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function validate(uuid: unknown): string | never {
  if (typeof uuid !== 'string' || !regex.test(uuid)) {
    throw new Error('invalid uuid');
  }
  return uuid;
}

export const CustomUuidScalar = new GraphQLScalarType({
  name: 'UUID',
  description: 'A simple UUID parser',
  serialize: (value) => validate(value),
  parseValue: (value) => validate(value),
  parseLiteral: (ast) =>
    validate(ast.kind === Kind.STRING ? ast.value : undefined),
});
```

Kemudian teruskan resolver kustom ke method `forRoot()`:

```typescript
@Module({
  imports: [
    GraphQLModule.forRoot({
      resolvers: { UUID: CustomUuidScalar },
    }),
  ],
})
export class AppModule {}
```

Sekarang Anda dapat menggunakan tipe `UUID` di class Anda:

```typescript
@Field(() => CustomUuidScalar)
uuid: string;
```

#### Schema first

Untuk mendefinisikan scalar kustom (lihat [scalar kustom](https://www.apollographql.com/docs/graphql-tools/scalars.html) di dokumentasi GraphQL Tools), buat definisi tipe dan resolver khusus. Seperti di dokumentasi resmi, kita akan menggunakan package `graphql-type-json`, yang mendefinisikan tipe scalar GraphQL `JSON`.

Mulailah dengan menginstal package tersebut:

```bash
$ npm i --save graphql-type-json
```

Setelah package terinstal, teruskan resolver kustom ke method `forRoot()`:

```typescript
import GraphQLJSON from 'graphql-type-json';

@Module({
  imports: [
    GraphQLModule.forRoot({
      typePaths: ['./**/*.graphql'],
      resolvers: { JSON: GraphQLJSON },
    }),
  ],
})
export class AppModule {}
```

Sekarang kita dapat menggunakan scalar `JSON` dalam definisi tipe kita:

```graphql
scalar JSON

type Foo {
  field: JSON
}
```

Cara lain untuk mendefinisikan tipe scalar adalah dengan membuat sebuah class. Misalkan Anda ingin menambahkan tipe `Date` ke schema Anda:

```typescript
import { Scalar, CustomScalar } from '@nestjs/graphql';
import { Kind, ValueNode } from 'graphql';

@Scalar('Date')
export class DateScalar implements CustomScalar<number, Date> {
  description = 'Date custom scalar type';

  parseValue(value: unknown): Date {
    return new Date(value as number); // value from the client
  }

  serialize(value: unknown): number {
    return (value as Date).getTime(); // value sent to the client
  }

  parseLiteral(ast: ValueNode): Date | null {
    if (ast.kind === Kind.INT) {
      return new Date(parseInt(ast.value, 10));
    }
    return null;
  }
}
```

Dengan ini terpasang, daftarkan `DateScalar` sebagai provider:

```typescript
@Module({
  providers: [DateScalar],
})
export class CommonModule {}
```

Sekarang Anda dapat menggunakan scalar `Date` dalam definisi tipe Anda:

```graphql
scalar Date
```

Secara bawaan, definisi TypeScript yang dihasilkan untuk setiap scalar kustom adalah `any`, yang tidak type-safe. Anda dapat mengonfigurasi bagaimana Nest menghasilkan typing untuk scalar kustom Anda saat menentukan cara menghasilkan tipe:

```typescript
import { GraphQLDefinitionsFactory } from '@nestjs/graphql';
import { join } from 'node:path';

const definitionsFactory = new GraphQLDefinitionsFactory();

definitionsFactory.generate({
  typePaths: ['./src/**/*.graphql'],
  path: join(process.cwd(), 'src/graphql.ts'),
  outputAs: 'class',
  defaultScalarType: 'unknown',
  customScalarTypeMapping: {
    DateTime: 'Date',
    BigNumber: '_BigNumber',
  },
  additionalHeader: "import _BigNumber from 'bignumber.js'",
});
```

> info **Petunjuk** Sebagai alternatif, Anda dapat menggunakan referensi tipe, misalnya, `DateTime: Date`. Dalam kasus ini, `GraphQLDefinitionsFactory` menggunakan property `name` dari tipe yang ditentukan (`Date.name`) untuk menghasilkan definisi TypeScript. Untuk tipe kustom (non-bawaan), Anda juga harus menambahkan pernyataan impor.

Sekarang, dengan tipe scalar kustom GraphQL berikut:

```graphql
scalar DateTime
scalar BigNumber
scalar Payload
```

Nest menghasilkan definisi TypeScript berikut di `src/graphql.ts`:

```typescript
import _BigNumber from 'bignumber.js';

export type DateTime = Date;
export type BigNumber = _BigNumber;
export type Payload = unknown;
```

Di sini, property `customScalarTypeMapping` memetakan setiap scalar kustom ke tipe TypeScript yang akan dideklarasikan untuknya. Property `additionalHeader` menambahkan impor apa pun yang diperlukan oleh definisi tipe ini. Terakhir, mengatur `defaultScalarType` menjadi `'unknown'` akan mengaliaskan scalar kustom apa pun yang tidak tercantum di `customScalarTypeMapping` ke `unknown` alih-alih `any`, yang mana [TypeScript merekomendasikan](https://www.typescriptlang.org/docs/handbook/release-notes/typescript-3-0.html#new-unknown-top-type) sejak versi 3.0 untuk keamanan tipe tambahan.

> info **Petunjuk** Contoh tersebut mengimpor `_BigNumber` dari `bignumber.js` dengan sebuah alias untuk menghindari [referensi tipe sirkular](https://github.com/Microsoft/TypeScript/issues/12525#issuecomment-263166239).
