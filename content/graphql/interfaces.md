### Interface

Seperti banyak sistem tipe lainnya, GraphQL mendukung interface. **Interface** adalah tipe abstrak yang mendefinisikan sekumpulan field yang harus disertakan oleh suatu tipe untuk mengimplementasikan interface tersebut (lihat [interface](https://graphql.org/learn/schema/#interfaces) di dokumentasi GraphQL).

#### Code first

Dalam pendekatan code first, Anda mendefinisikan interface GraphQL dengan membuat class abstrak yang dianotasi dengan decorator `@InterfaceType()`, yang diekspor dari package `@nestjs/graphql`.

```typescript
import { Field, ID, InterfaceType } from '@nestjs/graphql';

@InterfaceType()
export abstract class Character {
  @Field(() => ID)
  id: string;

  @Field()
  name: string;
}
```

> warning **Peringatan** Interface TypeScript tidak dapat digunakan untuk mendefinisikan interface GraphQL.

Ini akan menghasilkan bagian berikut dari schema GraphQL dalam SDL:

```graphql
interface Character {
  id: ID!
  name: String!
}
```

Untuk mengimplementasikan interface `Character`, gunakan key `implements`:

```typescript
@ObjectType({
  implements: () => [Character],
})
export class Human implements Character {
  id: string;
  name: string;
}
```

> info **Petunjuk** Decorator `@ObjectType()` diekspor dari package `@nestjs/graphql`.

Fungsi `resolveType()` default yang dihasilkan oleh library menentukan tipe berdasarkan nilai yang dikembalikan dari method resolver. Ini berarti Anda harus mengembalikan instance class, bukan literal objek JavaScript biasa.

Untuk menyediakan fungsi `resolveType()` kustom, teruskan property `resolveType` di dalam objek opsi decorator `@InterfaceType()`:

```typescript
@InterfaceType({
  resolveType(book) {
    if (book.colors) {
      return ColoringBook;
    }
    return TextBook;
  },
})
export abstract class Book {
  @Field(() => ID)
  id: string;

  @Field()
  title: string;
}
```

#### Interface resolver

Sejauh ini, interface hanya memungkinkan Anda berbagi definisi field dengan objek-objek Anda. Untuk turut berbagi implementasi field resolver, buatlah interface resolver khusus:

```typescript
import { Args, Info, Parent, ResolveField, Resolver } from '@nestjs/graphql';

@Resolver((type) => Character) // Reminder: Character is an interface
export class CharacterInterfaceResolver {
  @ResolveField(() => [Character])
  friends(
    @Parent() character, // Resolved object that implements Character
    @Info() { parentType }, // Type of the object that implements Character
    @Args('search', { type: () => String }) searchTerm: string,
  ) {
    // Get character's friends
    return [];
  }
}
```

Field resolver `friends` kini terdaftar secara otomatis untuk semua tipe objek yang mengimplementasikan interface `Character`.

> warning **Peringatan** Hal ini memerlukan pengaturan property `inheritResolversFromInterfaces` menjadi `true` pada konfigurasi `GraphQLModule`.

#### Schema first

Untuk mendefinisikan interface dalam pendekatan schema first, buat interface GraphQL menggunakan SDL:

```graphql
interface Character {
  id: ID!
  name: String!
}
```

Kemudian, Anda dapat menggunakan fitur pembuatan typing (seperti yang ditunjukkan pada bab [memulai cepat GraphQL](/graphql/quick-start)) untuk menghasilkan definisi TypeScript yang sesuai:

```typescript
export interface Character {
  id: string;
  name: string;
}
```

Interface memerlukan field `__resolveType` tambahan di dalam peta resolver untuk menentukan tipe mana yang dirujuk oleh interface tersebut. Buat class `CharactersResolver` dan definisikan method `__resolveType`, yang mengembalikan nama tipe konkretnya:

```typescript
@Resolver('Character')
export class CharactersResolver {
  @ResolveField()
  __resolveType(value) {
    if ('age' in value) {
      return 'Person';
    }
    return null;
  }
}
```

> info **Petunjuk** Semua decorator diekspor dari package `@nestjs/graphql`.
