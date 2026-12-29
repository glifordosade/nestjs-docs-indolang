### Federation

Federation memungkinkan Anda memecah server GraphQL monolitik menjadi microservice-microservice independen. Ini terdiri dari dua komponen: sebuah gateway dan satu atau lebih microservice terfederasi. Setiap microservice menyimpan sebagian schema, dan gateway menggabungkan schema-schema tersebut menjadi satu schema tunggal yang dikonsumsi oleh klien.

Seperti yang dijelaskan dalam [pengantar federation oleh Apollo](https://blog.apollographql.com/apollo-federation-f260cf525d21), federation dirancang berdasarkan prinsip-prinsip inti berikut:

- Membangun graph harus bersifat **deklaratif.** Dengan federation, Anda menyusun graph secara deklaratif dari dalam schema Anda alih-alih menulis kode schema stitching secara imperatif.
- Kode harus dipisahkan berdasarkan **tanggung jawab (concern)**, bukan berdasarkan tipe. Sering kali tidak ada satu tim pun yang mengendalikan setiap aspek dari tipe penting seperti User atau Product, sehingga definisi tipe-tipe tersebut sebaiknya didistribusikan ke berbagai tim dan codebase, alih-alih dipusatkan.
- Graph harus sederhana untuk dikonsumsi oleh klien. Bersama-sama, layanan-layanan terfederasi dapat membentuk graph yang lengkap dan berfokus pada produk yang secara akurat mencerminkan bagaimana ia dikonsumsi di sisi klien.
- Ini hanyalah **GraphQL**, yang hanya menggunakan fitur bahasa yang mematuhi spesifikasi. Bahasa pemrograman apa pun, tidak hanya JavaScript, dapat mengimplementasikan federation.

> info **Petunjuk** Subgraph yang dibangun dengan `ApolloFederationDriver` atau `MercuriusFederationDriver` mendukung subscription (dengan opsi `subscriptions` untuk Apollo, atau `subscription: true` untuk Mercurius). Apollo Gateway (`ApolloGatewayDriver`) tidak meneruskan subscription ke subgraph, sehingga untuk mengeksposnya melalui satu endpoint terfederasi, gunakan router yang mendukung subscription terfederasi, seperti Apollo Router, atau gateway Mercurius (tetapkan `subscription: true` pada gateway dan `wsUrl` untuk setiap layanan).

Pada bagian-bagian berikut, kita akan menyiapkan aplikasi demo yang terdiri dari sebuah gateway dan dua endpoint terfederasi: layanan Users dan layanan Posts.

#### Federation dengan Apollo

Mulailah dengan menginstal dependensi yang diperlukan:

```bash
$ npm install --save @apollo/subgraph
```

#### Schema first

Layanan Users menyediakan schema sederhana. Direktif `@key` memberi tahu query planner Apollo bahwa instance `User` tertentu dapat diambil berdasarkan `id`-nya. Perhatikan juga bahwa schema ini memperluas tipe `Query`.

```graphql
type User @key(fields: "id") {
  id: ID!
  name: String!
}

extend type Query {
  getUser(id: ID!): User
}
```

Resolver menyediakan satu method tambahan bernama `resolveReference()`. Gateway Apollo memanggil method ini setiap kali sumber daya terkait memerlukan sebuah instance `User`. Anda akan melihat contohnya pada layanan Posts nanti. Method tersebut harus dianotasi dengan decorator `@ResolveReference()`.

```typescript
import { Args, Query, Resolver, ResolveReference } from '@nestjs/graphql';
import { UsersService } from './users.service.js';

@Resolver('User')
export class UsersResolver {
  constructor(private usersService: UsersService) {}

  @Query()
  getUser(@Args('id') id: string) {
    return this.usersService.findById(id);
  }

  @ResolveReference()
  resolveReference(reference: { __typename: string; id: string }) {
    return this.usersService.findById(reference.id);
  }
}
```

Terakhir, hubungkan semuanya dengan mendaftarkan `GraphQLModule` menggunakan driver `ApolloFederationDriver` di dalam objek konfigurasi:

```typescript
import {
  ApolloFederationDriver,
  ApolloFederationDriverConfig,
} from '@nestjs/apollo';
import { Module } from '@nestjs/common';
import { GraphQLModule } from '@nestjs/graphql';
import { UsersResolver } from './users.resolver.js';

@Module({
  imports: [
    GraphQLModule.forRoot<ApolloFederationDriverConfig>({
      driver: ApolloFederationDriver,
      typePaths: ['**/*.graphql'],
    }),
  ],
  providers: [UsersResolver],
})
export class AppModule {}
```

#### Code first

Mulailah dengan menambahkan beberapa decorator tambahan ke entity `User`:

```ts
import { Directive, Field, ID, ObjectType } from '@nestjs/graphql';

@ObjectType()
@Directive('@key(fields: "id")')
export class User {
  @Field(() => ID)
  id: number;

  @Field()
  name: string;
}
```

Resolver menyediakan satu method tambahan bernama `resolveReference()`. Gateway Apollo memanggil method ini setiap kali sumber daya terkait memerlukan sebuah instance `User`. Anda akan melihat contohnya pada layanan Posts nanti. Method tersebut harus dianotasi dengan decorator `@ResolveReference()`.

```ts
import { Args, Query, Resolver, ResolveReference } from '@nestjs/graphql';
import { User } from './user.entity.js';
import { UsersService } from './users.service.js';

@Resolver(() => User)
export class UsersResolver {
  constructor(private usersService: UsersService) {}

  @Query(() => User)
  getUser(@Args('id') id: number): User {
    return this.usersService.findById(id);
  }

  @ResolveReference()
  resolveReference(reference: { __typename: string; id: number }): User {
    return this.usersService.findById(reference.id);
  }
}
```

Terakhir, hubungkan semuanya dengan mendaftarkan `GraphQLModule` menggunakan driver `ApolloFederationDriver` di dalam objek konfigurasi:

```typescript
import {
  ApolloFederationDriver,
  ApolloFederationDriverConfig,
} from '@nestjs/apollo';
import { Module } from '@nestjs/common';
import { GraphQLModule } from '@nestjs/graphql';
import { UsersResolver } from './users.resolver.js';
import { UsersService } from './users.service.js'; // Not included in this example

@Module({
  imports: [
    GraphQLModule.forRoot<ApolloFederationDriverConfig>({
      driver: ApolloFederationDriver,
      autoSchemaFile: true,
    }),
  ],
  providers: [UsersResolver, UsersService],
})
export class AppModule {}
```

Contoh yang dapat dijalankan tersedia untuk pendekatan [code first](https://github.com/nestjs/nest/tree/master/sample/31-graphql-federation-code-first/users-application) dan [schema first](https://github.com/nestjs/nest/tree/master/sample/32-graphql-federation-schema-first/users-application).

#### Contoh terfederasi: Posts

Layanan Posts menyajikan postingan yang teragregasi melalui query `getPosts`, serta memperluas tipe `User` dengan field `user.posts`.

#### Schema first

Layanan Posts mereferensikan tipe `User` di dalam schema-nya dengan menandainya menggunakan kata kunci `extend`. Layanan ini juga mendeklarasikan satu field tambahan pada tipe `User` (`posts`). Perhatikan direktif `@key` yang digunakan untuk mencocokkan instance `User`, dan direktif `@external` yang menunjukkan bahwa field `id` dikelola di tempat lain.

```graphql
type Post @key(fields: "id") {
  id: ID!
  title: String!
  body: String!
  user: User
}

extend type User @key(fields: "id") {
  id: ID! @external
  posts: [Post]
}

extend type Query {
  getPosts: [Post]
}
```

Pada contoh berikut, `PostsResolver` menyediakan method `getUser()` yang mengembalikan sebuah referensi berisi `__typename` ditambah property tambahan apa pun yang dibutuhkan aplikasi Anda untuk me-resolve referensi tersebut, dalam hal ini `id`. Gateway menggunakan `__typename` untuk menentukan microservice yang bertanggung jawab atas tipe `User` dan mengambil instance yang sesuai. Untuk me-resolve referensi tersebut, gateway mengirimkan request ke layanan Users yang dijelaskan di atas, yang kemudian mengeksekusi method `resolveReference()` miliknya.

```typescript
import { Query, Resolver, Parent, ResolveField } from '@nestjs/graphql';
import { PostsService } from './posts.service.js';
import type { Post } from './posts.interfaces.js';

@Resolver('Post')
export class PostsResolver {
  constructor(private postsService: PostsService) {}

  @Query('getPosts')
  getPosts() {
    return this.postsService.findAll();
  }

  @ResolveField('user')
  getUser(@Parent() post: Post) {
    return { __typename: 'User', id: post.userId };
  }
}
```

Terakhir, daftarkan `GraphQLModule`, seperti pada layanan Users.

```typescript
import {
  ApolloFederationDriver,
  ApolloFederationDriverConfig,
} from '@nestjs/apollo';
import { Module } from '@nestjs/common';
import { GraphQLModule } from '@nestjs/graphql';
import { PostsResolver } from './posts.resolver.js';

@Module({
  imports: [
    GraphQLModule.forRoot<ApolloFederationDriverConfig>({
      driver: ApolloFederationDriver,
      typePaths: ['**/*.graphql'],
    }),
  ],
  providers: [PostsResolver],
})
export class AppModule {}
```

#### Code first

Pertama, deklarasikan sebuah class yang merepresentasikan entity `User`. Meskipun entity itu sendiri berada di layanan lain, layanan ini menggunakannya (dan memperluas definisinya). Perhatikan direktif `@extends` dan `@external`.

```ts
import { Directive, ObjectType, Field, ID } from '@nestjs/graphql';
import { Post } from './post.entity.js';

@ObjectType()
@Directive('@extends')
@Directive('@key(fields: "id")')
export class User {
  @Field(() => ID)
  @Directive('@external')
  id: number;

  @Field(() => [Post])
  posts?: Post[];
}
```

Selanjutnya, buat resolver untuk ekstensi dari entity `User`:

```ts
import { Parent, ResolveField, Resolver } from '@nestjs/graphql';
import { PostsService } from './posts.service.js';
import { Post } from './post.entity.js';
import { User } from './user.entity.js';

@Resolver(() => User)
export class UsersResolver {
  constructor(private readonly postsService: PostsService) {}

  @ResolveField(() => [Post])
  public posts(@Parent() user: User): Post[] {
    return this.postsService.forAuthor(user.id);
  }
}
```

Kemudian definisikan class entity `Post`:

```ts
import { Directive, Field, ID, Int, ObjectType } from '@nestjs/graphql';
import { User } from './user.entity.js';

@ObjectType()
@Directive('@key(fields: "id")')
export class Post {
  @Field(() => ID)
  id: number;

  @Field()
  title: string;

  @Field(() => Int)
  authorId: number;

  @Field(() => User)
  user?: User;
}
```

Dan resolver-nya:

```ts
import { Query, Args, ResolveField, Resolver, Parent } from '@nestjs/graphql';
import { PostsService } from './posts.service.js';
import { Post } from './post.entity.js';
import { User } from './user.entity.js';

@Resolver(() => Post)
export class PostsResolver {
  constructor(private readonly postsService: PostsService) {}

  @Query(() => Post)
  findPost(@Args('id') id: number): Post {
    return this.postsService.findOne(id);
  }

  @Query(() => [Post])
  getPosts(): Post[] {
    return this.postsService.all();
  }

  @ResolveField(() => User)
  user(@Parent() post: Post): any {
    return { __typename: 'User', id: post.authorId };
  }
}
```

Terakhir, satukan semuanya di dalam sebuah module. Perhatikan opsi build schema, yang menentukan bahwa `User` adalah tipe yatim/eksternal (orphaned).

```ts
import {
  ApolloFederationDriver,
  ApolloFederationDriverConfig,
} from '@nestjs/apollo';
import { Module } from '@nestjs/common';
import { GraphQLModule } from '@nestjs/graphql';
import { User } from './user.entity.js';
import { PostsResolver } from './posts.resolver.js';
import { UsersResolver } from './users.resolver.js';
import { PostsService } from './posts.service.js'; // Not included in this example

@Module({
  imports: [
    GraphQLModule.forRoot<ApolloFederationDriverConfig>({
      driver: ApolloFederationDriver,
      autoSchemaFile: true,
      buildSchemaOptions: {
        orphanedTypes: [User],
      },
    }),
  ],
  providers: [PostsResolver, UsersResolver, PostsService],
})
export class AppModule {}
```

Contoh yang dapat dijalankan tersedia untuk pendekatan [code first](https://github.com/nestjs/nest/tree/master/sample/31-graphql-federation-code-first/posts-application) dan [schema first](https://github.com/nestjs/nest/tree/master/sample/32-graphql-federation-schema-first/posts-application).

#### Contoh terfederasi: Gateway

Mulailah dengan menginstal dependensi yang diperlukan:

```bash
$ npm install --save @apollo/gateway
```

Gateway memerlukan daftar endpoint, dan ia menemukan schema yang sesuai secara otomatis. Oleh karena itu, implementasi gateway sama untuk kedua pendekatan, baik code first maupun schema first.

```typescript
import { IntrospectAndCompose } from '@apollo/gateway';
import { ApolloGatewayDriver, ApolloGatewayDriverConfig } from '@nestjs/apollo';
import { Module } from '@nestjs/common';
import { GraphQLModule } from '@nestjs/graphql';

@Module({
  imports: [
    GraphQLModule.forRoot<ApolloGatewayDriverConfig>({
      driver: ApolloGatewayDriver,
      server: {
        // ... Apollo Server options
      },
      gateway: {
        supergraphSdl: new IntrospectAndCompose({
          subgraphs: [
            { name: 'users', url: 'http://user-service/graphql' },
            { name: 'posts', url: 'http://post-service/graphql' },
          ],
        }),
      },
    }),
  ],
})
export class AppModule {}
```

Contoh yang dapat dijalankan tersedia untuk pendekatan [code first](https://github.com/nestjs/nest/tree/master/sample/31-graphql-federation-code-first/gateway) dan [schema first](https://github.com/nestjs/nest/tree/master/sample/32-graphql-federation-schema-first/gateway).

#### Federation dengan Mercurius

Mulailah dengan menginstal dependensi yang diperlukan:

```bash
$ npm install --save @apollo/subgraph @nestjs/mercurius
```

> info **Catatan** Package `@apollo/subgraph` diperlukan untuk membangun schema subgraph (fungsi `buildSubgraphSchema` dan `printSubgraphSchema`).

#### Schema first

Layanan Users menyediakan schema sederhana. Direktif `@key` memberi tahu query planner Mercurius bahwa instance `User` tertentu dapat diambil berdasarkan `id`-nya. Perhatikan juga bahwa schema ini memperluas tipe `Query`.

```graphql
type User @key(fields: "id") {
  id: ID!
  name: String!
}

extend type Query {
  getUser(id: ID!): User
}
```

Resolver menyediakan satu method tambahan bernama `resolveReference()`. Gateway Mercurius memanggil method ini setiap kali sumber daya terkait memerlukan sebuah instance `User`. Anda akan melihat contohnya pada layanan Posts nanti. Method tersebut harus dianotasi dengan decorator `@ResolveReference()`.

```typescript
import { Args, Query, Resolver, ResolveReference } from '@nestjs/graphql';
import { UsersService } from './users.service.js';

@Resolver('User')
export class UsersResolver {
  constructor(private usersService: UsersService) {}

  @Query()
  getUser(@Args('id') id: string) {
    return this.usersService.findById(id);
  }

  @ResolveReference()
  resolveReference(reference: { __typename: string; id: string }) {
    return this.usersService.findById(reference.id);
  }
}
```

Terakhir, hubungkan semuanya dengan mendaftarkan `GraphQLModule` menggunakan driver `MercuriusFederationDriver` di dalam objek konfigurasi:

```typescript
import {
  MercuriusFederationDriver,
  MercuriusFederationDriverConfig,
} from '@nestjs/mercurius';
import { Module } from '@nestjs/common';
import { GraphQLModule } from '@nestjs/graphql';
import { UsersResolver } from './users.resolver.js';

@Module({
  imports: [
    GraphQLModule.forRoot<MercuriusFederationDriverConfig>({
      driver: MercuriusFederationDriver,
      typePaths: ['**/*.graphql'],
    }),
  ],
  providers: [UsersResolver],
})
export class AppModule {}
```

#### Code first

Mulailah dengan menambahkan beberapa decorator tambahan ke entity `User`:

```ts
import { Directive, Field, ID, ObjectType } from '@nestjs/graphql';

@ObjectType()
@Directive('@key(fields: "id")')
export class User {
  @Field(() => ID)
  id: number;

  @Field()
  name: string;
}
```

Resolver tersebut menyediakan satu method tambahan bernama `resolveReference()`. Gateway Mercurius memanggil method ini setiap kali resource terkait memerlukan instance `User`. Anda akan melihat contohnya pada layanan Posts nanti. Method ini harus dianotasi dengan decorator `@ResolveReference()`.

```ts
import { Args, Query, Resolver, ResolveReference } from '@nestjs/graphql';
import { User } from './user.entity.js';
import { UsersService } from './users.service.js';

@Resolver(() => User)
export class UsersResolver {
  constructor(private usersService: UsersService) {}

  @Query(() => User)
  getUser(@Args('id') id: number): User {
    return this.usersService.findById(id);
  }

  @ResolveReference()
  resolveReference(reference: { __typename: string; id: number }): User {
    return this.usersService.findById(reference.id);
  }
}
```

Terakhir, hubungkan semuanya dengan mendaftarkan `GraphQLModule` menggunakan driver `MercuriusFederationDriver` di dalam objek konfigurasi:

```typescript
import {
  MercuriusFederationDriver,
  MercuriusFederationDriverConfig,
} from '@nestjs/mercurius';
import { Module } from '@nestjs/common';
import { GraphQLModule } from '@nestjs/graphql';
import { UsersResolver } from './users.resolver.js';
import { UsersService } from './users.service.js'; // Not included in this example

@Module({
  imports: [
    GraphQLModule.forRoot<MercuriusFederationDriverConfig>({
      driver: MercuriusFederationDriver,
      autoSchemaFile: true,
    }),
  ],
  providers: [UsersResolver, UsersService],
})
export class AppModule {}
```

#### Contoh federasi: Posts

Layanan Posts menyajikan post teragregasi melalui query `getPosts`, dan juga memperluas tipe `User` dengan field `user.posts`.

#### Schema first

Layanan Posts mereferensikan tipe `User` di dalam schema-nya dengan menandainya menggunakan kata kunci `extend`. Layanan ini juga mendeklarasikan satu field tambahan pada tipe `User` (`posts`). Perhatikan direktif `@key` yang digunakan untuk mencocokkan instance `User`, dan direktif `@external` yang menunjukkan bahwa field `id` dikelola di tempat lain.

```graphql
type Post @key(fields: "id") {
  id: ID!
  title: String!
  body: String!
  user: User
}

extend type User @key(fields: "id") {
  id: ID! @external
  posts: [Post]
}

extend type Query {
  getPosts: [Post]
}
```

Pada contoh berikut, `PostsResolver` menyediakan method `getUser()` yang mengembalikan referensi berisi `__typename` beserta property tambahan apa pun yang diperlukan aplikasi Anda untuk me-resolve referensi tersebut, dalam hal ini `id`. Gateway menggunakan `__typename` untuk menentukan microservice yang bertanggung jawab atas tipe `User` dan mengambil instance yang sesuai. Untuk me-resolve referensi tersebut, gateway mengirimkan request ke layanan Users yang dijelaskan di atas, yang kemudian mengeksekusi method `resolveReference()` miliknya.

```typescript
import { Query, Resolver, Parent, ResolveField } from '@nestjs/graphql';
import { PostsService } from './posts.service.js';
import type { Post } from './posts.interfaces.js';

@Resolver('Post')
export class PostsResolver {
  constructor(private postsService: PostsService) {}

  @Query('getPosts')
  getPosts() {
    return this.postsService.findAll();
  }

  @ResolveField('user')
  getUser(@Parent() post: Post) {
    return { __typename: 'User', id: post.userId };
  }
}
```

Terakhir, daftarkan `GraphQLModule`, sama seperti pada layanan Users.

```typescript
import {
  MercuriusFederationDriver,
  MercuriusFederationDriverConfig,
} from '@nestjs/mercurius';
import { Module } from '@nestjs/common';
import { GraphQLModule } from '@nestjs/graphql';
import { PostsResolver } from './posts.resolver.js';

@Module({
  imports: [
    GraphQLModule.forRoot<MercuriusFederationDriverConfig>({
      driver: MercuriusFederationDriver,
      typePaths: ['**/*.graphql'],
    }),
  ],
  providers: [PostsResolver],
})
export class AppModule {}
```

#### Code first

Pertama, deklarasikan sebuah class yang merepresentasikan entity `User`. Meskipun entity itu sendiri berada di layanan lain, layanan ini menggunakannya (dan memperluas definisinya). Perhatikan direktif `@extends` dan `@external`.

```ts
import { Directive, ObjectType, Field, ID } from '@nestjs/graphql';
import { Post } from './post.entity.js';

@ObjectType()
@Directive('@extends')
@Directive('@key(fields: "id")')
export class User {
  @Field(() => ID)
  @Directive('@external')
  id: number;

  @Field(() => [Post])
  posts?: Post[];
}
```

Selanjutnya, buat resolver untuk ekstensi entity `User`:

```ts
import { Parent, ResolveField, Resolver } from '@nestjs/graphql';
import { PostsService } from './posts.service.js';
import { Post } from './post.entity.js';
import { User } from './user.entity.js';

@Resolver(() => User)
export class UsersResolver {
  constructor(private readonly postsService: PostsService) {}

  @ResolveField(() => [Post])
  public posts(@Parent() user: User): Post[] {
    return this.postsService.forAuthor(user.id);
  }
}
```

Kemudian definisikan class entity `Post`:

```ts
import { Directive, Field, ID, Int, ObjectType } from '@nestjs/graphql';
import { User } from './user.entity.js';

@ObjectType()
@Directive('@key(fields: "id")')
export class Post {
  @Field(() => ID)
  id: number;

  @Field()
  title: string;

  @Field(() => Int)
  authorId: number;

  @Field(() => User)
  user?: User;
}
```

Dan resolver-nya:

```ts
import { Query, Args, ResolveField, Resolver, Parent } from '@nestjs/graphql';
import { PostsService } from './posts.service.js';
import { Post } from './post.entity.js';
import { User } from './user.entity.js';

@Resolver(() => Post)
export class PostsResolver {
  constructor(private readonly postsService: PostsService) {}

  @Query(() => Post)
  findPost(@Args('id') id: number): Post {
    return this.postsService.findOne(id);
  }

  @Query(() => [Post])
  getPosts(): Post[] {
    return this.postsService.all();
  }

  @ResolveField(() => User)
  user(@Parent() post: Post): any {
    return { __typename: 'User', id: post.authorId };
  }
}
```

Terakhir, satukan semuanya di dalam sebuah module. Perhatikan opsi build schema yang menentukan bahwa `User` adalah tipe yatim (eksternal).

```ts
import {
  MercuriusFederationDriver,
  MercuriusFederationDriverConfig,
} from '@nestjs/mercurius';
import { Module } from '@nestjs/common';
import { GraphQLModule } from '@nestjs/graphql';
import { User } from './user.entity.js';
import { PostsResolver } from './posts.resolver.js';
import { UsersResolver } from './users.resolver.js';
import { PostsService } from './posts.service.js'; // Not included in this example

@Module({
  imports: [
    GraphQLModule.forRoot<MercuriusFederationDriverConfig>({
      driver: MercuriusFederationDriver,
      autoSchemaFile: true,
      buildSchemaOptions: {
        orphanedTypes: [User],
      },
    }),
  ],
  providers: [PostsResolver, UsersResolver, PostsService],
})
export class AppModule {}
```

#### Contoh federasi: Gateway

Mulailah dengan menginstal dependensi yang diperlukan:

```bash
$ npm install --save @mercuriusjs/gateway
```

Gateway memerlukan daftar endpoint, dan akan menemukan schema yang sesuai secara otomatis. Oleh karena itu, implementasi gateway sama untuk pendekatan code first maupun schema first.

```typescript
import {
  MercuriusGatewayDriver,
  MercuriusGatewayDriverConfig,
} from '@nestjs/mercurius';
import { Module } from '@nestjs/common';
import { GraphQLModule } from '@nestjs/graphql';

@Module({
  imports: [
    GraphQLModule.forRoot<MercuriusGatewayDriverConfig>({
      driver: MercuriusGatewayDriver,
      gateway: {
        services: [
          { name: 'users', url: 'http://user-service/graphql' },
          { name: 'posts', url: 'http://post-service/graphql' },
        ],
      },
    }),
  ],
})
export class AppModule {}
```

### Federation 2

Menurut [dokumentasi Apollo](https://www.apollographql.com/docs/federation/federation-2/new-in-federation-2), Federation 2 meningkatkan pengalaman pengembang dari Apollo Federation asli (disebut Federation 1 di bagian ini) dan kompatibel mundur (backward compatible) dengan sebagian besar supergraph asli.

> warning **Peringatan** Mercurius belum sepenuhnya mendukung Federation 2. Lihat daftar Apollo untuk [library subgraph yang mendukung Federation 2](https://www.apollographql.com/docs/federation/supported-subgraphs#javascript--typescript).

Pada bagian-bagian berikut, kita akan meningkatkan contoh sebelumnya ke Federation 2.

#### Contoh federasi: Users

Di Federation 2, entity tidak memiliki subgraph asal, sehingga Anda tidak perlu lagi memperluas `Query`. Untuk detail lebih lanjut, lihat [topik entity](https://www.apollographql.com/docs/federation/federation-2/new-in-federation-2#entities) di dokumentasi Apollo Federation 2.

#### Schema first

Hapus kata kunci `extend` dari schema. Untuk mengaktifkan Federation 2, schema juga harus mengimpor direktif federasi yang digunakannya dengan direktif `@link`:

```graphql
extend schema @link(url: "https://specs.apollo.dev/federation/v2.0", import: ["@key"])

type User @key(fields: "id") {
  id: ID!
  name: String!
}

type Query {
  getUser(id: ID!): User
}
```

#### Code first

Untuk menggunakan Federation 2, tentukan versi federasi di opsi `autoSchemaFile`. Nest kemudian akan menambahkan direktif `@link` ke schema yang dihasilkan untuk Anda.

```ts
import {
  ApolloFederationDriver,
  ApolloFederationDriverConfig,
} from '@nestjs/apollo';
import { Module } from '@nestjs/common';
import { GraphQLModule } from '@nestjs/graphql';
import { UsersResolver } from './users.resolver.js';
import { UsersService } from './users.service.js'; // Not included in this example

@Module({
  imports: [
    GraphQLModule.forRoot<ApolloFederationDriverConfig>({
      driver: ApolloFederationDriver,
      autoSchemaFile: {
        federation: 2,
      },
    }),
  ],
  providers: [UsersResolver, UsersService],
})
export class AppModule {}
```

#### Contoh federasi: Posts

Dengan alasan yang sama, Anda tidak perlu lagi memperluas `User` dan `Query`.

#### Schema first

Hapus kata kunci `extend` dan direktif `@external` dari schema, lalu tambahkan direktif `@link`:

```graphql
extend schema @link(url: "https://specs.apollo.dev/federation/v2.0", import: ["@key"])

type Post @key(fields: "id") {
  id: ID!
  title: String!
  body: String!
  user: User
}

type User @key(fields: "id") {
  id: ID!
  posts: [Post]
}

type Query {
  getPosts: [Post]
}
```

#### Code first

Karena entity `User` tidak lagi diperluas, hapus direktif `@extends` dan `@external` dari `User`:

```ts
import { Directive, ObjectType, Field, ID } from '@nestjs/graphql';
import { Post } from './post.entity.js';

@ObjectType()
@Directive('@key(fields: "id")')
export class User {
  @Field(() => ID)
  id: number;

  @Field(() => [Post])
  posts?: Post[];
}
```

Sama seperti pada layanan Users, konfigurasikan `GraphQLModule` untuk menggunakan Federation 2:

```ts
import {
  ApolloFederationDriver,
  ApolloFederationDriverConfig,
} from '@nestjs/apollo';
import { Module } from '@nestjs/common';
import { GraphQLModule } from '@nestjs/graphql';
import { User } from './user.entity.js';
import { PostsResolver } from './posts.resolver.js';
import { UsersResolver } from './users.resolver.js';
import { PostsService } from './posts.service.js'; // Not included in this example

@Module({
  imports: [
    GraphQLModule.forRoot<ApolloFederationDriverConfig>({
      driver: ApolloFederationDriver,
      autoSchemaFile: {
        federation: 2,
      },
      buildSchemaOptions: {
        orphanedTypes: [User],
      },
    }),
  ],
  providers: [PostsResolver, UsersResolver, PostsService],
})
export class AppModule {}
```

#### Menyembunyikan operasi dari supergraph

Untuk menjaga agar sebuah query, mutation, atau field tidak muncul di API supergraph publik sementara subgraph tetap melayaninya, tandai dengan direktif `@inaccessible` dari Federation 2. Dengan pendekatan code first, gunakan decorator `@Directive()`:

```typescript
@Query(() => Int)
@Directive('@inaccessible')
internalStats() {
  return this.statsService.count();
}
```

Operasi tersebut tetap dapat dieksekusi di subgraph dan tercantum dalam `_service {{ '{' }} sdl {{ '}' }}` miliknya, tetapi komposisi akan mengecualikannya dari schema supergraph yang dilihat oleh klien.
