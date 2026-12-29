### Union

Tipe union mirip dengan antarmuka, tetapi tidak menentukan field umum apa pun di antara tipe-tipe tersebut (lihat [tipe union](https://graphql.org/learn/schema/#union-types) dalam dokumentasi GraphQL). Union berguna untuk mengembalikan tipe data yang saling terpisah dari satu field.

#### Code first

Untuk mendefinisikan tipe union GraphQL, pertama definisikan class-class yang membentuk union tersebut. Mengikuti [contoh tipe union](https://www.apollographql.com/docs/apollo-server/schema/unions-interfaces/#union-type) dari dokumentasi Apollo, kita akan membuat dua class. Pertama, `Book`:

```typescript
import { Field, ObjectType } from '@nestjs/graphql';

@ObjectType()
export class Book {
  @Field()
  title: string;
}
```

Lalu `Author`:

```typescript
import { Field, ObjectType } from '@nestjs/graphql';

@ObjectType()
export class Author {
  @Field()
  name: string;
}
```

Setelah itu, daftarkan union `ResultUnion` menggunakan fungsi `createUnionType` yang diekspor dari package `@nestjs/graphql`:

```typescript
export const ResultUnion = createUnionType({
  name: 'ResultUnion',
  types: () => [Author, Book] as const,
});
```

> warning **Peringatan** Tambahkan const assertion (`as const`) ke array yang dikembalikan oleh property `types` pada fungsi `createUnionType`. Tanpanya, TypeScript akan menghasilkan berkas deklarasi yang tidak tepat saat waktu kompilasi, dan penggunaan union dari proyek lain akan gagal dengan error.

Sekarang Anda dapat mereferensikan `ResultUnion` dalam sebuah query:

```typescript
@Query(() => [ResultUnion])
search(): Array<typeof ResultUnion> {
  return [new Author(), new Book()];
}
```

Ini menghasilkan bagian schema GraphQL berikut dalam SDL:

```graphql
type Author {
  name: String!
}

type Book {
  title: String!
}

union ResultUnion = Author | Book

type Query {
  search: [ResultUnion!]!
}
```

Fungsi `resolveType()` bawaan yang dihasilkan oleh library menentukan tipe berdasarkan nilai yang dikembalikan dari method resolver. Artinya, Anda harus mengembalikan instance class, bukan literal objek JavaScript biasa.

Untuk menyediakan fungsi `resolveType()` kustom, teruskan property `resolveType` di dalam objek opsi pada fungsi `createUnionType()`:

```typescript
export const ResultUnion = createUnionType({
  name: 'ResultUnion',
  types: () => [Author, Book] as const,
  resolveType(value) {
    if (value.name) {
      return Author;
    }
    if (value.title) {
      return Book;
    }
    return null;
  },
});
```

#### Schema first

Untuk mendefinisikan union dalam pendekatan schema first, buat union GraphQL dengan SDL:

```graphql
type Author {
  name: String!
}

type Book {
  title: String!
}

union ResultUnion = Author | Book
```

Kemudian, Anda dapat menggunakan fitur pembuatan typings (seperti yang ditunjukkan pada bab [memulai cepat GraphQL](/graphql/quick-start)) untuk menghasilkan definisi TypeScript yang sesuai:

```typescript
export class Author {
  name: string;
}

export class Book {
  title: string;
}

export type ResultUnion = Author | Book;
```

Union memerlukan field `__resolveType` tambahan di dalam peta resolver untuk menentukan ke tipe mana union tersebut di-resolve. Buat class `ResultUnionResolver` dan definisikan method `__resolveType`, yang mengembalikan nama tipe konkretnya. Ingat untuk mendaftarkan `ResultUnionResolver` sebagai provider di dalam sebuah module.

```typescript
@Resolver('ResultUnion')
export class ResultUnionResolver {
  @ResolveField()
  __resolveType(value) {
    if (value.name) {
      return 'Author';
    }
    if (value.title) {
      return 'Book';
    }
    return null;
  }
}
```

> info **Petunjuk** Semua decorator diekspor dari package `@nestjs/graphql`.

### Enum

Tipe enumerasi adalah jenis scalar khusus yang dibatasi pada sekumpulan nilai tertentu yang diizinkan (lihat [tipe enumerasi](https://graphql.org/learn/schema/#enumeration-types) dalam dokumentasi GraphQL). Tipe ini memungkinkan Anda untuk:

- memvalidasi bahwa setiap argumen dari tipe ini merupakan salah satu nilai yang diizinkan
- mengomunikasikan melalui sistem tipe bahwa suatu field akan selalu menjadi salah satu dari sekumpulan nilai yang terbatas

#### Code first

Dalam pendekatan code first, Anda mendefinisikan tipe enum GraphQL dengan membuat enum TypeScript:

```typescript
export enum AllowedColor {
  RED,
  GREEN,
  BLUE,
}
```

Setelah itu, daftarkan enum `AllowedColor` menggunakan fungsi `registerEnumType` yang diekspor dari package `@nestjs/graphql`:

```typescript
registerEnumType(AllowedColor, {
  name: 'AllowedColor',
});
```

Sekarang Anda dapat mereferensikan `AllowedColor` dalam tipe-tipe Anda:

```typescript
@Field(type => AllowedColor)
favoriteColor: AllowedColor;
```

Ini menghasilkan bagian schema GraphQL berikut dalam SDL:

```graphql
enum AllowedColor {
  RED
  GREEN
  BLUE
}
```

Untuk menyediakan deskripsi bagi enum, teruskan property `description` ke fungsi `registerEnumType()`:

```typescript
registerEnumType(AllowedColor, {
  name: 'AllowedColor',
  description: 'The supported colors.',
});
```

Untuk menyediakan deskripsi bagi nilai-nilai enum, atau untuk menandai suatu nilai sebagai deprecated, teruskan property `valuesMap`:

```typescript
registerEnumType(AllowedColor, {
  name: 'AllowedColor',
  description: 'The supported colors.',
  valuesMap: {
    RED: {
      description: 'The default color.',
    },
    BLUE: {
      deprecationReason: 'Too blue.',
    },
  },
});
```

Ini menghasilkan schema GraphQL berikut dalam SDL:

```graphql
"""
The supported colors.
"""
enum AllowedColor {
  """
  The default color.
  """
  RED
  GREEN
  BLUE @deprecated(reason: "Too blue.")
}
```

#### Schema first

Untuk mendefinisikan enum dalam pendekatan schema first, buat enum GraphQL dengan SDL:

```graphql
enum AllowedColor {
  RED
  GREEN
  BLUE
}
```

Kemudian Anda dapat menggunakan fitur pembuatan typings (seperti yang ditunjukkan pada bab [memulai cepat GraphQL](/graphql/quick-start)) untuk menghasilkan definisi TypeScript yang sesuai:

```typescript
export enum AllowedColor {
  RED = "RED",
  GREEN = "GREEN",
  BLUE = "BLUE"
}
```

Terkadang backend menggunakan nilai internal yang berbeda untuk sebuah enum daripada nilai yang diekspos di API publik. Dalam contoh ini, API berisi `RED`, tetapi resolver menggunakan `#f00` sebagai gantinya (lihat [nilai internal](https://www.apollographql.com/docs/apollo-server/schema/scalars-enums/#internal-values) dalam dokumentasi Apollo). Untuk melakukan ini, deklarasikan objek resolver untuk enum `AllowedColor`:

```typescript
export const allowedColorResolver: Partial<Record<keyof typeof AllowedColor, any>> = {
  RED: '#f00',
};
```

> info **Petunjuk** Semua decorator diekspor dari package `@nestjs/graphql`.

Kemudian teruskan objek resolver ini di dalam property `resolvers` pada method `GraphQLModule#forRoot()`:

```typescript
GraphQLModule.forRoot({
  resolvers: {
    AllowedColor: allowedColorResolver,
  },
});
```
