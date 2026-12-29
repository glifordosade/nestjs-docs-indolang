### Mutation

Sebagian besar pembahasan tentang GraphQL berfokus pada pengambilan data, namun setiap platform data yang lengkap juga memerlukan cara untuk memodifikasi data di sisi server. Di REST, setiap request dapat menyebabkan efek samping di server, namun praktik terbaiknya adalah tidak memodifikasi data pada request `GET`. GraphQL serupa: secara teknis, setiap query dapat diimplementasikan untuk menulis data. Namun, seperti halnya REST, konvensinya adalah mengirimkan setiap operasi yang menyebabkan penulisan data secara eksplisit sebagai mutation (lihat [Mutation](https://graphql.org/learn/queries/#mutations) pada dokumentasi GraphQL).

[Dokumentasi resmi Apollo](https://www.apollographql.com/docs/graphql-tools/generate-schema.html) menggunakan contoh mutation `upvotePost()`, yang menambah nilai property `votes` sebuah postingan. Untuk membuat mutation serupa di Nest, gunakan decorator `@Mutation()`.

#### Code first

Tambahkan method lain ke `AuthorsResolver` dari bab [Resolver](/graphql/resolvers).

```typescript
@Mutation(() => Post)
async upvotePost(@Args({ name: 'postId', type: () => Int }) postId: number) {
  return this.postsService.upvoteById({ id: postId });
}
```

> info **Petunjuk** Semua decorator (misalnya, `@Resolver`, `@ResolveField`, `@Args`, dll.) diekspor dari package `@nestjs/graphql`.

Hal ini menghasilkan bagian berikut dari schema GraphQL dalam SDL:

```graphql
type Mutation {
  upvotePost(postId: Int!): Post!
}
```

Method `upvotePost()` menerima `postId` (`Int`) sebagai argumen dan mengembalikan entity `Post` yang telah diperbarui. Karena alasan yang dijelaskan pada bab [Resolver](/graphql/resolvers), Anda harus menetapkan tipe yang diharapkan secara eksplisit.

Jika mutation perlu menerima sebuah objek sebagai argumen, buatlah sebuah **input type**. Input type adalah jenis khusus dari tipe objek yang dapat diteruskan sebagai argumen (lihat [Input type](https://graphql.org/learn/schema/#input-types) pada dokumentasi GraphQL). Untuk mendeklarasikan input type, gunakan decorator `@InputType()`.

```typescript
import { InputType, Field } from '@nestjs/graphql';

@InputType()
export class UpvotePostInput {
  @Field()
  postId: number;
}
```

> info **Petunjuk** Decorator `@InputType()` menerima objek opsi sebagai argumen, sehingga Anda dapat, misalnya, menentukan deskripsi input type. Karena keterbatasan sistem refleksi metadata TypeScript, Anda harus menggunakan decorator `@Field()` untuk menunjukkan tipe, atau menggunakan [plugin CLI](/graphql/cli-plugin).

Anda kemudian dapat menggunakan tipe ini di dalam class resolver:

```typescript
@Mutation(() => Post)
async upvotePost(
  @Args('upvotePostData') upvotePostData: UpvotePostInput,
) {}
```

#### Query payload mutation

Payload mutation dapat mengekspos tipe root `Query`, sehingga klien dapat mengambil ulang data apa pun setelah mutation dalam satu perjalanan bolak-balik (round trip). Pada pendekatan code first, referensikan tipe root yang dihasilkan berdasarkan namanya:

```typescript
@ObjectType()
export class AddTodoPayload {
  @Field(() => Todo)
  todo: Todo;

  @Field(() => 'Query')
  query: object;
}

@Mutation(() => AddTodoPayload)
addTodo(@Args('title') title: string) {
  const todo = this.todosService.create(title);
  return { todo, query: {} };
}
```

Nilai apa pun dapat digunakan sebagai nilai `query` (objek kosong sudah cukup), karena resolver root query tidak bergantung pada parent-nya. Pada pendekatan schema first, deklarasikan `query: Query!` pada tipe payload di SDL Anda.

#### Schema first

Perluas `AuthorsResolver` dari bab [Resolver](/graphql/resolvers).

```typescript
@Mutation()
async upvotePost(@Args('postId') postId: number) {
  return this.postsService.upvoteById({ id: postId });
}
```

Contoh ini mengasumsikan bahwa logika bisnis (melakukan query pada postingan dan menambah nilai property `votes`-nya) berada di dalam `PostsService`. Logika tersebut bisa sesederhana atau serumit yang diperlukan. Inti dari contoh ini adalah menunjukkan bagaimana resolver berinteraksi dengan provider lain.

Langkah terakhir adalah menambahkan mutation tersebut ke definisi tipe yang ada.

```graphql
type Author {
  id: Int!
  firstName: String
  lastName: String
  posts: [Post]
}

type Post {
  id: Int!
  title: String
  votes: Int
}

type Query {
  author(id: Int!): Author
}

type Mutation {
  upvotePost(postId: Int!): Post
}
```

Mutation `upvotePost(postId: Int!): Post` sekarang menjadi bagian dari API GraphQL aplikasi.
