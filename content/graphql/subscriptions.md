### Subscription

Selain mengambil data dengan query dan memodifikasi data dengan mutation, spesifikasi GraphQL mendukung tipe operasi ketiga yang disebut `subscription`. Subscription GraphQL mendorong data dari server ke klien yang memilih untuk mendengarkan pesan real-time. Seperti query, subscription menentukan sekumpulan field yang akan dikirimkan ke klien. Namun, alih-alih langsung mengembalikan satu hasil, mereka membuka sebuah saluran (channel), dan server mengirimkan hasil ke klien setiap kali suatu event tertentu terjadi.

Kasus penggunaan umum untuk subscription adalah memberi tahu klien tentang event tertentu, seperti pembuatan objek baru atau pembaruan field (lihat [Subscriptions](https://www.apollographql.com/docs/react/data/subscriptions) di dokumentasi Apollo).

#### Mengaktifkan subscription dengan driver Apollo

Subscription ditransportasikan melalui WebSockets oleh package [graphql-ws](https://github.com/enisdenjo/graphql-ws). `@nestjs/graphql` sudah bergantung padanya, tetapi instal juga di proyek Anda jika Anda mengimpor langsung darinya (misalnya, tipe `Context` yang digunakan di [Autentikasi melalui WebSockets](/graphql/subscriptions#autentikasi-melalui-websocket)):

```bash
$ npm i --save graphql-ws
```

Kemudian aktifkan transport tersebut:

```typescript
GraphQLModule.forRoot<ApolloDriverConfig>({
  driver: ApolloDriver,
  subscriptions: {
    'graphql-ws': true,
  },
}),
```

> warning **Peringatan** Dukungan untuk `subscriptions-transport-ws` telah **dihapus** di `@nestjs/graphql` v14. Package tersebut tidak lagi menjadi dependensi, dan kunci `'subscriptions-transport-ws'` tidak lagi diterima dalam objek opsi `subscriptions`. Jika Anda sedang melakukan peningkatan (upgrade), ganti kunci tersebut dengan `'graphql-ws'` dan perbarui klien Anda ke protokol yang lebih baru. Kedua protokol tersebut tidak kompatibel secara wire-protocol, sehingga klien yang masih menggunakan `subscriptions-transport-ws` akan gagal terhubung. Signature callback `onConnect` juga berbeda: dengan `graphql-ws`, ia menerima konteks koneksi, dan nilai konteks tambahan diletakkan di field `extra` miliknya (lihat [Autentikasi melalui WebSockets](/graphql/subscriptions#autentikasi-melalui-websocket) di bawah).

#### Code first

Untuk membuat subscription dengan pendekatan code first, gunakan decorator `@Subscription()` (diekspor dari package `@nestjs/graphql`) dan class `PubSub` dari package `graphql-subscriptions`, yang menyediakan **publish/subscribe API** sederhana.

Handler subscription berikut **melakukan subscribe** ke sebuah event dengan memanggil `PubSub#asyncIterableIterator`. Method ini menerima satu argumen, `triggerName`, yang sesuai dengan nama topik event.

```typescript
const pubSub = new PubSub();

@Resolver(() => Author)
export class AuthorResolver {
  // ...
  @Subscription(() => Comment)
  commentAdded() {
    return pubSub.asyncIterableIterator('commentAdded');
  }
}
```

> info **Petunjuk** Semua decorator diekspor dari package `@nestjs/graphql`, sedangkan class `PubSub` diekspor dari package `graphql-subscriptions` (`npm i graphql-subscriptions`).

> warning **Catatan** `PubSub` adalah class yang mengekspos API `publish` dan `subscribe` sederhana. Pelajari selengkapnya di [panduan penyiapan graphql-subscriptions](https://www.apollographql.com/docs/graphql-subscriptions/setup.html). Dokumentasi Apollo memperingatkan bahwa [implementasi bawaan](https://github.com/apollographql/graphql-subscriptions#getting-started-with-your-first-subscription) tidak cocok untuk produksi. Aplikasi produksi sebaiknya menggunakan implementasi `PubSub` yang didukung oleh penyimpanan eksternal (lihat daftar [implementasi PubSub](https://github.com/apollographql/graphql-subscriptions#pubsub-implementations)).

Ini menghasilkan bagian berikut dari schema GraphQL dalam SDL:

```graphql
type Subscription {
  commentAdded: Comment!
}
```

Subscription, menurut definisinya, mengembalikan sebuah objek dengan satu property tingkat atas yang kuncinya adalah nama subscription tersebut. Nama ini diwarisi dari nama method handler subscription (yaitu, `commentAdded` di atas), atau disediakan secara eksplisit melalui opsi `name` pada argumen kedua ke decorator `@Subscription()`, seperti yang ditunjukkan di bawah ini.

```typescript
@Subscription(() => Comment, {
  name: 'commentAdded',
})
subscribeToCommentAdded() {
  return pubSub.asyncIterableIterator('commentAdded');
}
```

Konstruksi ini menghasilkan SDL yang sama dengan contoh kode sebelumnya, tetapi memisahkan nama method dari nama subscription.

#### Memublikasikan

Untuk memublikasikan event, gunakan method `PubSub#publish`. Method ini sering dipanggil di dalam mutation untuk memicu pembaruan di sisi klien ketika bagian dari object graph telah berubah. Misalnya:

```typescript
@@filename(posts/posts.resolver)
@Mutation(() => Comment)
async addComment(
  @Args('postId', { type: () => Int }) postId: number,
  @Args('comment', { type: () => CommentInput }) comment: CommentInput,
) {
  const newComment = this.commentsService.addComment({ id: postId, comment });
  pubSub.publish('commentAdded', { commentAdded: newComment });
  return newComment;
}
```

Method `PubSub#publish` menerima `triggerName` (sekali lagi, anggap saja sebagai nama topik event) sebagai parameter pertama, dan event payload sebagai parameter kedua. Seperti yang telah disebutkan, sebuah subscription, berdasarkan definisinya, mengembalikan sebuah nilai, dan nilai tersebut memiliki bentuk (shape). Lihat kembali SDL yang dihasilkan untuk subscription `commentAdded`:

```graphql
type Subscription {
  commentAdded: Comment!
}
```

Ini memberi tahu kita bahwa subscription harus mengembalikan sebuah objek dengan property tingkat atas bernama `commentAdded` yang nilainya berupa objek `Comment`. Bentuk dari event payload yang dipancarkan oleh method `PubSub#publish` harus sesuai dengan bentuk nilai yang diharapkan untuk dikembalikan oleh subscription. Pada contoh di atas, pernyataan `pubSub.publish('commentAdded', {{ '{' }} commentAdded: newComment {{ '}' }})` memublikasikan event `commentAdded` dengan payload yang bentuknya sesuai. Jika bentuknya tidak sesuai, subscription akan gagal saat event diselesaikan (resolved).

#### Memfilter subscription

Untuk memfilter event tertentu, atur property `filter` ke sebuah fungsi filter. Fungsi ini bekerja seperti callback yang diteruskan ke method `filter()` milik array. Fungsi ini menerima dua argumen: `payload`, yang berisi event payload (seperti yang dikirim oleh publisher event), dan `variables`, yang berisi argumen apa pun yang diteruskan bersama request subscription. Fungsi ini mengembalikan nilai boolean yang menentukan apakah event tersebut harus dipublikasikan ke listener klien.

```typescript
@Subscription(() => Comment, {
  filter: (payload, variables) =>
    payload.commentAdded.title === variables.title,
})
commentAdded(@Args('title') title: string) {
  return pubSub.asyncIterableIterator('commentAdded');
}
```

#### Mengubah payload subscription

Untuk mengubah event payload yang dipublikasikan, atur property `resolve` ke sebuah fungsi. Fungsi tersebut menerima event payload (seperti yang dikirim oleh publisher event) dan mengembalikan nilai yang sesuai.

```typescript
@Subscription(() => Comment, {
  resolve: value => value,
})
commentAdded() {
  return pubSub.asyncIterableIterator('commentAdded');
}
```

> warning **Catatan** Jika Anda menggunakan opsi `resolve`, kembalikan payload yang tidak dibungkus (dalam contoh kita, kembalikan objek `newComment` secara langsung, bukan objek `{{ '{' }} commentAdded: newComment {{ '}' }}`).

Untuk mengakses provider yang di-inject (misalnya, untuk memvalidasi data dengan layanan eksternal), gunakan konstruksi berikut.

```typescript
@Subscription(() => Comment, {
  resolve(this: AuthorResolver, value) {
    // "this" refers to an instance of "AuthorResolver"
    return value;
  }
})
commentAdded() {
  return pubSub.asyncIterableIterator('commentAdded');
}
```

Konstruksi yang sama juga berfungsi untuk filter:

```typescript
@Subscription(() => Comment, {
  filter(this: AuthorResolver, payload, variables) {
    // "this" refers to an instance of "AuthorResolver"
    return payload.commentAdded.title === variables.title;
  }
})
commentAdded() {
  return pubSub.asyncIterableIterator('commentAdded');
}
```

#### Schema first

Untuk membuat subscription yang setara di Nest, gunakan decorator `@Subscription()`.

```typescript
const pubSub = new PubSub();

@Resolver('Author')
export class AuthorResolver {
  // ...
  @Subscription()
  commentAdded() {
    return pubSub.asyncIterableIterator('commentAdded');
  }
}
```

Untuk memfilter event tertentu berdasarkan konteks dan argumen, atur property `filter`.

```typescript
@Subscription('commentAdded', {
  filter: (payload, variables) =>
    payload.commentAdded.title === variables.title,
})
commentAdded() {
  return pubSub.asyncIterableIterator('commentAdded');
}
```

Untuk mengubah payload yang dipublikasikan, gunakan fungsi `resolve`.

```typescript
@Subscription('commentAdded', {
  resolve: value => value,
})
commentAdded() {
  return pubSub.asyncIterableIterator('commentAdded');
}
```

Untuk mengakses provider yang di-inject (misalnya, untuk memvalidasi data dengan layanan eksternal), gunakan konstruksi berikut:

```typescript
@Subscription('commentAdded', {
  resolve(this: AuthorResolver, value) {
    // "this" refers to an instance of "AuthorResolver"
    return value;
  }
})
commentAdded() {
  return pubSub.asyncIterableIterator('commentAdded');
}
```

Konstruksi yang sama juga berfungsi untuk filter:

```typescript
@Subscription('commentAdded', {
  filter(this: AuthorResolver, payload, variables) {
    // "this" refers to an instance of "AuthorResolver"
    return payload.commentAdded.title === variables.title;
  }
})
commentAdded() {
  return pubSub.asyncIterableIterator('commentAdded');
}
```

Langkah terakhir adalah memperbarui file definisi tipe.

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

type Comment {
  id: String
  content: String
}

type Subscription {
  commentAdded(title: String!): Comment
}
```

Dengan ini, kita telah membuat satu subscription `commentAdded(title: String!): Comment`. [Contoh schema first lengkap](https://github.com/nestjs/nest/blob/master/sample/12-graphql-schema-first) tersedia di repository NestJS.

#### PubSub

Contoh di atas membuat instance `PubSub` lokal. Pendekatan yang lebih disarankan adalah mendefinisikan `PubSub` sebagai [provider](/fundamentals/custom-providers) dan melakukan inject melalui constructor (menggunakan decorator `@Inject()`), sehingga instance yang sama digunakan kembali di seluruh aplikasi. Misalnya, definisikan provider sebagai berikut, lalu inject `'PUB_SUB'` di tempat yang diperlukan.

```typescript
{
  provide: 'PUB_SUB',
  useValue: new PubSub(),
}
```

#### Menyesuaikan server subscription

Untuk menyesuaikan server subscription (misalnya, untuk mengubah path-nya yang secara default sama dengan path endpoint GraphQL), teruskan objek opsi untuk `graphql-ws` pada property `subscriptions`:

```typescript
GraphQLModule.forRoot<ApolloDriverConfig>({
  driver: ApolloDriver,
  subscriptions: {
    'graphql-ws': {
      path: '/graphql',
    },
  },
});
```

Untuk mengonfigurasi sendiri server WebSocket yang mendasarinya (misalnya, untuk mengaktifkan `perMessageDeflate`, membatasi `maxPayload`, atau menambahkan pemeriksaan `verifyClient`), buat `WebSocketServer` [`ws`](https://github.com/websockets/ws) dan teruskan sebagai `server`:

```typescript
import { WebSocketServer } from 'ws';

GraphQLModule.forRoot<ApolloDriverConfig>({
  driver: ApolloDriver,
  subscriptions: {
    'graphql-ws': {
      server: new WebSocketServer({
        noServer: true,
        path: '/subscriptions',
        maxPayload: 1024 * 1024,
      }),
    },
  },
});
```

- Server harus dibuat dengan `noServer: true`: Nest merutekan request HTTP upgrade ke server tersebut, dan melempar error jika tidak demikian.
- Jika server memiliki `path`, nilai tersebut lebih diprioritaskan daripada `graphql-ws.path` dan path endpoint GraphQL.
- Server diserahkan ke `graphql-ws`, yang mengganti opsi `handleProtocols`-nya dan, saat aplikasi dimatikan, menutupnya serta menghapus semua listener-nya.
- Gunakan server terpisah untuk setiap `GraphQLModule`; satu instance tidak dapat dibagikan antar module.

Ketika listener `upgrade` lain berbagi server HTTP (misalnya, gateway yang menggunakan [`WsAdapter`](/websockets/adapter#library-ws)), Nest menyerahkan request upgrade untuk path lain kepadanya, dan menutup koneksi jika tidak ada listener yang menjawab handshake dalam waktu satu detik. Jika listener lain menjawab terlambat, misalnya setelah mengautentikasi request, naikkan batas waktu dengan `unclaimedUpgradeTimeout` (dalam milidetik), atau atur ke `0` untuk menyerahkan koneksi tersebut ke listener lain:

```typescript
GraphQLModule.forRoot<ApolloDriverConfig>({
  driver: ApolloDriver,
  subscriptions: {
    'graphql-ws': {
      unclaimedUpgradeTimeout: 5000,
    },
  },
});
```

> info **Petunjuk** Hanya implementasi `ws` yang didukung. Adapter Fastify dan uWebSockets dari `graphql-ws` tidak dapat dipasang dengan cara ini.

#### Autentikasi melalui WebSocket

Untuk memeriksa apakah pengguna telah diautentikasi, gunakan fungsi callback `onConnect`, yang dapat Anda tentukan dalam opsi `subscriptions`.

Dengan `graphql-ws`, callback `onConnect` menerima konteks koneksi, termasuk `connectionParams`.

```typescript
GraphQLModule.forRoot<ApolloDriverConfig>({
  driver: ApolloDriver,
  subscriptions: {
    'graphql-ws': {
      onConnect: (context: Context<any>) => {
        const { connectionParams, extra } = context;
        const authToken = connectionParams.authToken;
        if (!isValid(authToken)) {
          throw new Error('Token is not valid');
        }
        // when using graphql-ws, additional context values should be stored in the extra field
        extra.user = { user: {} };
      },
    },
  },
  context: ({ extra }) => {
    // you can now access your additional context value through the extra field
  },
});
```

#### Mengaktifkan subscription dengan driver Mercurius

Untuk mengaktifkan subscription, atur property `subscription` ke `true`.

```typescript
GraphQLModule.forRoot<MercuriusDriverConfig>({
  driver: MercuriusDriver,
  subscription: true,
}),
```

> info **Petunjuk** Anda juga dapat meneruskan objek opsi untuk menyiapkan emitter kustom, memvalidasi koneksi masuk, dll. Lihat opsi `subscription` di [opsi plugin Mercurius](https://github.com/mercurius-js/mercurius/blob/master/docs/api/options.md#plugin-options).

#### Code first

Untuk membuat subscription dengan pendekatan code first, gunakan decorator `@Subscription()` (yang diekspor dari package `@nestjs/graphql`) dan class `PubSub` dari package `mercurius`, yang menyediakan **API publish/subscribe** sederhana.

Handler subscription berikut **berlangganan** ke sebuah event dengan memanggil `PubSub#subscribe`. Method ini menerima nama topik sebagai argumennya.

```typescript
@Resolver(() => Author)
export class AuthorResolver {
  // ...
  @Subscription(() => Comment)
  commentAdded(@Context('pubsub') pubSub: PubSub) {
    return pubSub.subscribe('commentAdded');
  }
}
```

> info **Petunjuk** Semua decorator yang digunakan pada contoh di atas diekspor dari package `@nestjs/graphql`, sedangkan class `PubSub` diekspor dari package `mercurius`.

> warning **Catatan** `PubSub` adalah class yang mengekspos API `publish` dan `subscribe` sederhana. Untuk mendaftarkan class `PubSub` kustom, lihat [Subscriptions dengan PubSub kustom](https://github.com/mercurius-js/mercurius/blob/master/docs/subscriptions.md#subscriptions-with-custom-pubsub) dalam dokumentasi Mercurius.

Ini menghasilkan bagian berikut dari schema GraphQL dalam SDL:

```graphql
type Subscription {
  commentAdded: Comment!
}
```

Subscription, berdasarkan definisinya, mengembalikan sebuah objek dengan satu property tingkat atas yang kuncinya adalah nama subscription tersebut. Nama ini diwarisi dari nama method handler subscription (yaitu, `commentAdded` di atas), atau diberikan secara eksplisit melalui opsi `name` pada argumen kedua decorator `@Subscription()`, seperti yang ditunjukkan di bawah ini.

```typescript
@Subscription(() => Comment, {
  name: 'commentAdded',
})
subscribeToCommentAdded(@Context('pubsub') pubSub: PubSub) {
  return pubSub.subscribe('commentAdded');
}
```

Konstruksi ini menghasilkan SDL yang sama seperti contoh kode sebelumnya, tetapi memisahkan nama method dari nama subscription.

#### Memublikasikan

Untuk memublikasikan event, gunakan method `PubSub#publish`. Method ini sering dipanggil di dalam mutation untuk memicu pembaruan di sisi klien ketika bagian dari object graph telah berubah. Misalnya:

```typescript
@@filename(posts/posts.resolver)
@Mutation(() => Comment)
async addComment(
  @Args('postId', { type: () => Int }) postId: number,
  @Args('comment', { type: () => CommentInput }) comment: CommentInput,
  @Context('pubsub') pubSub: PubSub,
) {
  const newComment = this.commentsService.addComment({ id: postId, comment });
  await pubSub.publish({
    topic: 'commentAdded',
    payload: {
      commentAdded: newComment
    }
  });
  return newComment;
}
```

Seperti yang telah disebutkan, sebuah subscription, berdasarkan definisinya, mengembalikan sebuah nilai, dan nilai tersebut memiliki bentuk (shape). Lihat kembali SDL yang dihasilkan untuk subscription `commentAdded`:

```graphql
type Subscription {
  commentAdded: Comment!
}
```

Ini memberi tahu kita bahwa subscription harus mengembalikan sebuah objek dengan property tingkat atas bernama `commentAdded` yang nilainya berupa objek `Comment`. Bentuk dari event payload yang dipancarkan oleh method `PubSub#publish` harus sesuai dengan bentuk nilai yang diharapkan untuk dikembalikan oleh subscription. Pada contoh di atas, pernyataan `pubSub.publish({{ '{' }} topic: 'commentAdded', payload: {{ '{' }} commentAdded: newComment {{ '}' }} {{ '}' }})` memublikasikan event `commentAdded` dengan payload yang bentuknya sesuai. Jika bentuknya tidak sesuai, subscription akan gagal saat event diselesaikan (resolved).

#### Memfilter subscription

Untuk memfilter event tertentu, atur property `filter` ke sebuah fungsi filter. Fungsi ini bekerja seperti callback yang diteruskan ke method `filter()` milik array. Fungsi ini menerima dua argumen: `payload`, yang berisi event payload (seperti yang dikirim oleh publisher event), dan `variables`, yang berisi argumen apa pun yang diteruskan bersama request subscription. Fungsi ini mengembalikan nilai boolean yang menentukan apakah event tersebut harus dipublikasikan ke listener klien.

```typescript
@Subscription(() => Comment, {
  filter: (payload, variables) =>
    payload.commentAdded.title === variables.title,
})
commentAdded(@Args('title') title: string, @Context('pubsub') pubSub: PubSub) {
  return pubSub.subscribe('commentAdded');
}
```

Untuk mengakses provider yang di-inject (misalnya, untuk memvalidasi data dengan layanan eksternal), gunakan konstruksi berikut.

```typescript
@Subscription(() => Comment, {
  filter(this: AuthorResolver, payload, variables) {
    // "this" refers to an instance of "AuthorResolver"
    return payload.commentAdded.title === variables.title;
  }
})
commentAdded(@Args('title') title: string, @Context('pubsub') pubSub: PubSub) {
  return pubSub.subscribe('commentAdded');
}
```

#### Schema first

Untuk membuat subscription yang setara di Nest, gunakan decorator `@Subscription()`.

```typescript
@Resolver('Author')
export class AuthorResolver {
  // ...
  @Subscription()
  commentAdded(@Context('pubsub') pubSub: PubSub) {
    return pubSub.subscribe('commentAdded');
  }
}
```

Untuk memfilter event tertentu berdasarkan konteks dan argumen, atur property `filter`.

```typescript
@Subscription('commentAdded', {
  filter: (payload, variables) =>
    payload.commentAdded.title === variables.title,
})
commentAdded(@Context('pubsub') pubSub: PubSub) {
  return pubSub.subscribe('commentAdded');
}
```

Untuk mengakses provider yang di-inject (misalnya, untuk memvalidasi data dengan layanan eksternal), gunakan konstruksi berikut:

```typescript
@Subscription('commentAdded', {
  filter(this: AuthorResolver, payload, variables) {
    // "this" refers to an instance of "AuthorResolver"
    return payload.commentAdded.title === variables.title;
  }
})
commentAdded(@Context('pubsub') pubSub: PubSub) {
  return pubSub.subscribe('commentAdded');
}
```

Langkah terakhir adalah memperbarui file definisi tipe.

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

type Comment {
  id: String
  content: String
}

type Subscription {
  commentAdded(title: String!): Comment
}
```

Dengan ini, kita telah membuat satu subscription `commentAdded(title: String!): Comment`.

#### PubSub

Contoh di atas menggunakan emitter `PubSub` default ([mqemitter](https://github.com/mcollina/mqemitter)). Untuk produksi, pendekatan yang lebih disarankan adalah menggunakan `mqemitter-redis`. Sebagai alternatif, Anda dapat menyediakan implementasi `PubSub` kustom (lihat [Subscriptions](https://github.com/mercurius-js/mercurius/blob/master/docs/subscriptions.md) dalam dokumentasi Mercurius).

```typescript
import mqemitterRedis from 'mqemitter-redis';

GraphQLModule.forRoot<MercuriusDriverConfig>({
  driver: MercuriusDriver,
  subscription: {
    emitter: mqemitterRedis({
      port: 6579,
      host: '127.0.0.1',
    }),
  },
});
```

#### Autentikasi melalui WebSocket

Untuk memeriksa apakah pengguna telah diautentikasi, gunakan fungsi callback `verifyClient`, yang dapat Anda tentukan dalam opsi `subscription`.

Callback `verifyClient` menerima objek `info` sebagai argumen pertamanya, yang dapat Anda gunakan untuk membaca header request.

```typescript
GraphQLModule.forRoot<MercuriusDriverConfig>({
  driver: MercuriusDriver,
  subscription: {
    verifyClient: (info, next) => {
      const authorization = info.req.headers?.authorization as string;
      if (!authorization?.startsWith('Bearer ')) {
        return next(false);
      }
      next(true);
    },
  }
}),
```
