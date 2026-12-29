## Memanfaatkan kekuatan TypeScript & GraphQL

[GraphQL](https://graphql.org/) adalah bahasa query untuk API dan runtime untuk memenuhi query tersebut dengan data Anda yang sudah ada. GraphQL menyelesaikan banyak masalah yang biasanya ditemukan pada REST API. Sebagai latar belakang, lihat [perbandingan GraphQL dan REST](https://www.apollographql.com/blog/graphql-vs-rest) ini. Dikombinasikan dengan [TypeScript](https://www.typescriptlang.org/), GraphQL memberi Anda keamanan tipe yang lebih baik untuk query Anda serta pengetikan end-to-end.

Bab ini mengasumsikan pemahaman dasar tentang GraphQL dan berfokus pada penggunaan module bawaan `@nestjs/graphql`. `GraphQLModule` dapat dikonfigurasi untuk menggunakan [Apollo](https://www.apollographql.com/) Server (dengan driver `@nestjs/apollo`) atau [Mercurius](https://github.com/mercurius-js/mercurius) (dengan driver `@nestjs/mercurius`). Nest menyediakan integrasi resmi untuk kedua package tersebut (lihat juga [integrasi pihak ketiga](/graphql/quick-start#integrasi-pihak-ketiga) di bawah).

Anda juga dapat membuat driver Anda sendiri (lihat [Membuat driver kustom](/graphql/other-features#creating-a-custom-driver)).

> info **Petunjuk** Untuk membangun API GraphQL lengkap langkah demi langkah, dengan autentikasi, nested field yang di-batch, otorisasi per-field, dan subscription, ikuti [Membangun API GraphQL di Node.js](/tutorials/graphql-api).

#### Instalasi

Mulailah dengan menginstal package yang diperlukan:

```bash
# For Express and Apollo (default)
$ npm i @nestjs/graphql @nestjs/apollo @apollo/server @as-integrations/express5 graphql

# For Fastify and Apollo
# npm i @nestjs/graphql @nestjs/apollo @apollo/server @as-integrations/fastify graphql

# For Fastify and Mercurius
# npm i @nestjs/graphql @nestjs/mercurius graphql mercurius
```

> warning **Peringatan** `@nestjs/apollo` v14 memerlukan **Apollo Server v5** (package `@apollo/server`). Jika Anda melakukan peningkatan dari versi Apollo Server yang lebih lama, lihat [panduan migrasi Apollo Server](https://www.apollographql.com/docs/apollo-server/migration/).

#### Ringkasan

Nest menawarkan dua cara untuk membangun aplikasi GraphQL: **code first** dan **schema first**. Pilihlah yang paling sesuai untuk Anda. Sebagian besar bab dalam bagian GraphQL ini dibagi menjadi dua bagian: satu untuk pendekatan **code first** dan satu untuk pendekatan **schema first**.

Pada pendekatan **code first**, Anda menggunakan decorator dan class TypeScript untuk menghasilkan schema GraphQL yang sesuai. Pendekatan ini cocok untuk Anda jika Anda lebih suka bekerja secara eksklusif di TypeScript dan menghindari berpindah-pindah antar sintaks bahasa.

Pada pendekatan **schema first**, sumber kebenarannya adalah sekumpulan berkas GraphQL SDL (Schema Definition Language). SDL adalah cara yang tidak bergantung pada bahasa pemrograman untuk berbagi berkas schema antar platform. Nest menghasilkan definisi TypeScript Anda (sebagai class atau interface) dari schema GraphQL, sehingga Anda tidak perlu menulis kode boilerplate yang berulang.

<app-banner-courses-graphql-cf></app-banner-courses-graphql-cf>

#### Memulai dengan GraphQL & TypeScript

> info **Petunjuk** Bab-bab berikut menggunakan package `@nestjs/apollo`. Untuk menggunakan Mercurius sebagai gantinya, lihat [Integrasi Mercurius](/graphql/quick-start#integrasi-mercurius).

Setelah package terinstal, impor `GraphQLModule` dan konfigurasikan dengan method statis `forRoot()`.

```typescript
@@filename()
import { Module } from '@nestjs/common';
import { GraphQLModule } from '@nestjs/graphql';
import { ApolloDriver, ApolloDriverConfig } from '@nestjs/apollo';

@Module({
  imports: [
    GraphQLModule.forRoot<ApolloDriverConfig>({
      driver: ApolloDriver,
    }),
  ],
})
export class AppModule {}
```

> info **Petunjuk** Untuk integrasi Mercurius, gunakan `MercuriusDriver` dan `MercuriusDriverConfig` sebagai gantinya. Keduanya diekspor dari package `@nestjs/mercurius`.

Method `forRoot()` menerima objek opsi, yang diteruskan ke instance driver di baliknya (lihat pengaturan yang tersedia untuk [Apollo](https://www.apollographql.com/docs/apollo-server/api/apollo-server) dan [Mercurius](https://github.com/mercurius-js/mercurius/blob/master/docs/api/options.md#plugin-options)). Sebagai contoh, untuk menonaktifkan GraphQL IDE, teruskan opsi berikut:

```typescript
@@filename()
import { Module } from '@nestjs/common';
import { GraphQLModule } from '@nestjs/graphql';
import { ApolloDriver, ApolloDriverConfig } from '@nestjs/apollo';

@Module({
  imports: [
    GraphQLModule.forRoot<ApolloDriverConfig>({
      driver: ApolloDriver,
      graphiql: false,
    }),
  ],
})
export class AppModule {}
```

> warning **Peringatan** IDE `graphql-playground` telah dihapus di `@nestjs/graphql` v14. Opsi `playground` hanya tersisa sebagai **alias boolean yang sudah tidak disarankan (deprecated) untuk GraphiQL**: `playground: false` menonaktifkan halaman landing dan `playground: true` mengaktifkan GraphiQL. Gunakan `graphiql` pada kode baru.

Dengan driver Apollo, opsi-opsi ini diteruskan ke konstruktor `ApolloServer`.

#### Mengakses objek request dan response

Opsi `context` adalah factory yang membangun konteks eksekusi GraphQL untuk setiap request. Gunakan opsi ini untuk mengekspos objek request dan response yang mendasarinya ke resolver Anda:

```typescript
GraphQLModule.forRoot<ApolloDriverConfig>({
  driver: ApolloDriver,
  context: ({ req, res }) => ({ req, res }),
}),
```

Anda kemudian dapat membacanya di dalam resolver dengan decorator `@Context()`:

```typescript
@Query(() => String)
userAgent(@Context('req') req: Request): string {
  return req.headers['user-agent'] ?? '';
}
```

> info **Petunjuk** Guard, interceptor, dan enhancer lainnya yang berjalan dalam konteks GraphQL dapat mengakses objek yang sama melalui `GqlExecutionContext.create(context).getContext()` (lihat [Fitur lainnya](/graphql/other-features)).

#### GraphQL IDE

[GraphiQL](https://github.com/graphql/graphiql) adalah GraphQL IDE grafis, interaktif, dan berbasis browser bawaan. IDE ini disajikan pada URL yang sama dengan server GraphQL itu sendiri, jadi Anda memerlukan server GraphQL dasar yang sudah dikonfigurasi dan berjalan untuk mengaksesnya. Untuk mencobanya sekarang, instal dan build [aplikasi contoh code first](https://github.com/nestjs/nest/tree/master/sample/23-graphql-code-first). Jika Anda mengikuti contoh kode ini, GraphiQL akan tersedia setelah Anda menyelesaikan langkah-langkah pada [bab Resolvers](/graphql/resolvers).

Saat aplikasi Anda berjalan, buka browser Anda dan arahkan ke `http://localhost:3000/graphql` (host dan port dapat berbeda bergantung pada konfigurasi Anda). Anda akan melihat GraphiQL, seperti yang ditunjukkan di bawah ini.

<figure>
  <img src="/assets/playground.png" alt="" />
</figure>

> info **Catatan** Integrasi `@nestjs/mercurius` juga menggunakan [GraphiQL](https://github.com/graphql/graphiql).

##### Mengaktifkan dan menonaktifkan GraphiQL

Sejak `@nestjs/graphql` v14, GraphiQL adalah satu-satunya GraphQL IDE bawaan; `graphql-playground` yang lama telah dihapus. Dengan driver Apollo, GraphiQL diaktifkan secara otomatis setiap kali `NODE_ENV` bukan `production`. Dalam pengembangan, ini bekerja tanpa konfigurasi apa pun; dalam produksi, halaman landing dinonaktifkan secara bawaan.

Untuk mengontrolnya secara eksplisit, gunakan opsi `graphiql`:

```typescript
GraphQLModule.forRoot<ApolloDriverConfig>({
  driver: ApolloDriver,
  graphiql: true, // force it on, including in production
}),
```

```typescript
GraphQLModule.forRoot<ApolloDriverConfig>({
  driver: ApolloDriver,
  graphiql: false, // disable the landing page entirely
}),
```

> warning **Peringatan** Opsi `playground` masih ada, tetapi hanya sebagai **alias boolean yang sudah usang (deprecated)** untuk `graphiql`. Jika keduanya diatur, `graphiql` lebih diutamakan. Migrasikan `playground: false` ke `graphiql: false` dan `playground: true` ke `graphiql: true`.

##### Mengonfigurasi GraphiQL

Untuk mengaktifkan GraphiQL sekaligus mengonfigurasinya, berikan sebuah objek alih-alih nilai boolean:

```typescript
GraphQLModule.forRoot<ApolloDriverConfig>({
  driver: ApolloDriver,
  graphiql: {
    url: '/graphql',
    headers: {
      authorization: 'Bearer <token>',
    },
    shouldPersistHeaders: true,
    isHeadersEditorEnabled: true,
    inputValueDeprecation: false,
  },
}),
```

Opsi yang tersedia adalah:

<table>
  <tr>
    <td><code>url</code></td>
    <td>Endpoint tujuan tempat IDE mengirimkan operasi. Nilai bawaannya mengikuti opsi <code>path</code> driver, jadi atur opsi ini hanya jika IDE harus menargetkan URL yang berbeda dari URL tempat IDE disajikan.</td>
  </tr>
  <tr>
    <td><code>headers</code></td>
    <td>Header yang diterapkan ke setiap request, misalnya header <code>authorization</code> yang telah dikonfigurasi sebelumnya selama pengembangan. Jika editor header diaktifkan dan pengguna mengatur header yang sama, nilai dari pengguna akan diprioritaskan.</td>
  </tr>
  <tr>
    <td><code>shouldPersistHeaders</code></td>
    <td>Apakah isi editor header disimpan secara persisten di penyimpanan browser. Nilai bawaan: <code>true</code>.</td>
  </tr>
  <tr>
    <td><code>isHeadersEditorEnabled</code></td>
    <td>Apakah editor header ditampilkan di dalam alat editor. Atur ke <code>false</code> untuk mencegah pengguna mengedit header. Nilai bawaan: <code>true</code>.</td>
  </tr>
  <tr>
    <td><code>inputValueDeprecation</code></td>
    <td>Jika <code>true</code>, dokumentasi schema menyertakan field input dan nilai argumen yang sudah usang (deprecated), serta introspeksi akan mengembalikannya. Nilai bawaan: <code>false</code>.</td>
  </tr>
</table>

> info **Petunjuk** Karena GraphiQL diaktifkan secara bawaan di luar lingkungan produksi, pengaturan yang umum dilakukan adalah membiarkan nilai bawaannya dan mengatur `graphiql: false` hanya untuk lingkungan non-produksi yang dapat diakses publik di mana IDE tidak boleh diekspos.

##### Subscription di dalam IDE

Jika aplikasi Anda menggunakan [subscription](/graphql/subscriptions), gunakan `graphql-ws`. Dukungan untuk `subscriptions-transport-ws` telah **dihapus**: opsi ini tidak lagi diterima sebagai key `subscriptions`, dan package tersebut tidak lagi menjadi dependensi.

```typescript
GraphQLModule.forRoot<ApolloDriverConfig>({
  driver: ApolloDriver,
  subscriptions: {
    'graphql-ws': true,
  },
}),
```

GraphiQL kemudian dapat mengeksekusi operasi subscription langsung ke server Anda.

#### Code first

Dalam pendekatan **code first**, Anda menggunakan decorator dan class TypeScript untuk menghasilkan schema GraphQL yang sesuai.

Untuk menggunakan pendekatan code first, mulailah dengan menambahkan property `autoSchemaFile` ke objek opsi:

```typescript
GraphQLModule.forRoot<ApolloDriverConfig>({
  driver: ApolloDriver,
  autoSchemaFile: join(process.cwd(), 'src/schema.gql'),
}),
```

Nilai property `autoSchemaFile` adalah path tempat schema yang dihasilkan secara otomatis akan ditulis. Sebagai alternatif, schema dapat dihasilkan secara langsung (on the fly) di memori. Untuk melakukannya, atur property `autoSchemaFile` ke `true`:

```typescript
GraphQLModule.forRoot<ApolloDriverConfig>({
  driver: ApolloDriver,
  autoSchemaFile: true,
}),
```

Secara bawaan, tipe-tipe dalam schema yang dihasilkan muncul sesuai urutan definisinya di dalam module yang disertakan. Untuk mengurutkan schema secara leksikografis, atur property `sortSchema` ke `true`:

```typescript
GraphQLModule.forRoot<ApolloDriverConfig>({
  driver: ApolloDriver,
  autoSchemaFile: join(process.cwd(), 'src/schema.gql'),
  sortSchema: true,
}),
```

#### Contoh

Sebuah [contoh code first](https://github.com/nestjs/nest/tree/master/sample/23-graphql-code-first) yang berfungsi penuh tersedia di repository NestJS.

#### Schema first

Untuk menggunakan pendekatan schema first, mulailah dengan menambahkan property `typePaths` ke objek opsi. Property `typePaths` memberi tahu `GraphQLModule` di mana harus mencari file definisi schema GraphQL SDL yang akan Anda tulis. File-file ini digabungkan di memori, sehingga Anda dapat memecah schema Anda ke dalam beberapa file dan menyimpannya di samping resolver terkait.

```typescript
GraphQLModule.forRoot<ApolloDriverConfig>({
  driver: ApolloDriver,
  typePaths: ['./**/*.graphql'],
}),
```

Anda biasanya juga memerlukan definisi TypeScript (class dan interface) yang sesuai dengan tipe GraphQL SDL. Menulisnya secara manual bersifat redundan dan melelahkan, serta membuat Anda tidak memiliki satu sumber kebenaran (single source of truth): setiap perubahan pada SDL memaksa Anda untuk memperbarui definisi TypeScript juga. Untuk mengatasi hal ini, package `@nestjs/graphql` dapat **menghasilkan secara otomatis** definisi TypeScript dari abstract syntax tree ([AST](https://en.wikipedia.org/wiki/Abstract_syntax_tree)). Untuk mengaktifkan fitur ini, tambahkan property `definitions` saat mengonfigurasi `GraphQLModule`.

```typescript
GraphQLModule.forRoot<ApolloDriverConfig>({
  driver: ApolloDriver,
  typePaths: ['./**/*.graphql'],
  definitions: {
    path: join(process.cwd(), 'src/graphql.ts'),
  },
}),
```

Property `path` dari objek `definitions` menentukan di mana output TypeScript yang dihasilkan akan disimpan. Secara bawaan, semua tipe TypeScript yang dihasilkan adalah interface. Untuk menghasilkan class sebagai gantinya, atur property `outputAs` ke `'class'`.

```typescript
GraphQLModule.forRoot<ApolloDriverConfig>({
  driver: ApolloDriver,
  typePaths: ['./**/*.graphql'],
  definitions: {
    path: join(process.cwd(), 'src/graphql.ts'),
    outputAs: 'class',
  },
}),
```

Pendekatan ini menghasilkan definisi TypeScript setiap kali aplikasi dijalankan. Sebagai alternatif, Anda dapat menulis skrip yang menghasilkannya sesuai permintaan (on demand). Misalnya, buat skrip `generate-typings.ts` berikut:

```typescript
import { GraphQLDefinitionsFactory } from '@nestjs/graphql';
import { join } from 'node:path';

const definitionsFactory = new GraphQLDefinitionsFactory();
definitionsFactory.generate({
  typePaths: ['./src/**/*.graphql'],
  path: join(process.cwd(), 'src/graphql.ts'),
  outputAs: 'class',
});
```

Sekarang Anda dapat menjalankan skrip ini sesuai permintaan:

```bash
$ ts-node generate-typings
```

> info **Petunjuk** Anda dapat mengompilasi skrip terlebih dahulu (misalnya dengan `tsc`) lalu menggunakan `node` untuk menjalankannya.

Untuk mengaktifkan mode watch pada skrip (menghasilkan ulang typing setiap kali file `.graphql` berubah), berikan opsi `watch` ke method `generate()`.

```typescript
definitionsFactory.generate({
  typePaths: ['./src/**/*.graphql'],
  path: join(process.cwd(), 'src/graphql.ts'),
  outputAs: 'class',
  watch: true,
});
```

Untuk menghasilkan field `__typename` tambahan bagi setiap tipe objek, aktifkan opsi `emitTypenameField`:

```typescript
definitionsFactory.generate({
  // ...
  emitTypenameField: true,
});
```

Untuk menghasilkan resolver (query, mutation, subscription) sebagai field biasa tanpa argumen, aktifkan opsi `skipResolverArgs`:

```typescript
definitionsFactory.generate({
  // ...
  skipResolverArgs: true,
});
```

Untuk menghasilkan enum sebagai tipe union TypeScript alih-alih enum TypeScript biasa, atur opsi `enumsAsTypes` ke `true`:

```typescript
definitionsFactory.generate({
  // ...
  enumsAsTypes: true,
});
```

#### Apollo Sandbox

Untuk menggunakan [Apollo Sandbox](https://www.apollographql.com/blog/announcement/platform/apollo-sandbox-an-open-graphql-ide-for-local-development/) alih-alih GraphiQL sebagai GraphQL IDE untuk pengembangan lokal, gunakan konfigurasi berikut:

```typescript
import { ApolloDriver, ApolloDriverConfig } from '@nestjs/apollo';
import { Module } from '@nestjs/common';
import { GraphQLModule } from '@nestjs/graphql';
import { ApolloServerPluginLandingPageLocalDefault } from '@apollo/server/plugin/landingPage/default';

@Module({
  imports: [
    GraphQLModule.forRoot<ApolloDriverConfig>({
      driver: ApolloDriver,
      graphiql: false,
      plugins: [ApolloServerPluginLandingPageLocalDefault()],
    }),
  ],
})
export class AppModule {}
```

#### Contoh

Sebuah [contoh schema first](https://github.com/nestjs/nest/tree/master/sample/12-graphql-schema-first) yang berfungsi penuh tersedia di repository NestJS.

#### Mengakses schema yang dihasilkan

Dalam beberapa keadaan, Anda mungkin menginginkan referensi ke objek schema yang dihasilkan. Misalnya, dalam pengujian end-to-end Anda kemudian dapat menjalankan query dengan package `graphql` secara langsung, tanpa HTTP listener apa pun.

Anda dapat mengakses schema yang dihasilkan (baik dalam pendekatan code first maupun schema first) menggunakan class `GraphQLSchemaHost`:

```typescript
const { schema } = app.get(GraphQLSchemaHost);
```

> info **Petunjuk** Anda harus memanggil getter `GraphQLSchemaHost#schema` setelah aplikasi diinisialisasi (setelah hook `onModuleInit` dipicu oleh method `app.listen()` atau `app.init()`).

#### Konfigurasi async

Saat Anda perlu meneruskan opsi module secara async alih-alih secara statis, gunakan method `forRootAsync()`. Seperti kebanyakan dynamic module lainnya, Nest menyediakan beberapa teknik untuk konfigurasi async.

Salah satu tekniknya adalah menggunakan fungsi factory:

```typescript
GraphQLModule.forRootAsync<ApolloDriverConfig>({
  driver: ApolloDriver,
  useFactory: () => ({
    typePaths: ['./**/*.graphql'],
  }),
}),
```

Seperti [factory provider](/fundamentals/custom-providers#factory-providers-usefactory) lainnya, fungsi factory dapat bersifat async dan dapat menyuntikkan dependensi melalui `inject`.

```typescript
GraphQLModule.forRootAsync<ApolloDriverConfig>({
  driver: ApolloDriver,
  imports: [ConfigModule],
  useFactory: async (configService: ConfigService) => ({
    typePaths: configService.get<string[]>('GRAPHQL_TYPE_PATHS'),
  }),
  inject: [ConfigService],
}),
```

Sebagai alternatif, Anda dapat mengonfigurasi `GraphQLModule` menggunakan class alih-alih factory, seperti yang ditunjukkan di bawah ini:

```typescript
GraphQLModule.forRootAsync<ApolloDriverConfig>({
  driver: ApolloDriver,
  useClass: GqlConfigService,
}),
```

Konstruksi di atas membuat instance `GqlConfigService` di dalam `GraphQLModule` dan menggunakannya untuk membuat objek opsi. `GqlConfigService` harus mengimplementasikan interface `GqlOptionsFactory`, seperti yang ditunjukkan di bawah ini. `GraphQLModule` memanggil method `createGqlOptions()` pada objek instance dari class yang diberikan.

```typescript
@Injectable()
class GqlConfigService implements GqlOptionsFactory {
  createGqlOptions(): ApolloDriverConfig {
    return {
      typePaths: ['./**/*.graphql'],
    };
  }
}
```

Untuk menggunakan kembali provider opsi yang sudah ada alih-alih membuat salinan privat di dalam `GraphQLModule`, gunakan sintaks `useExisting`.

```typescript
GraphQLModule.forRootAsync<ApolloDriverConfig>({
  driver: ApolloDriver,
  imports: [ConfigModule],
  useExisting: ConfigService,
}),
```

#### Integrasi Mercurius

Sebagai pengganti Apollo, pengguna [Fastify](/http/performance#fastify-adapter) dapat menggunakan driver `@nestjs/mercurius`.

```typescript
@@filename()
import { Module } from '@nestjs/common';
import { GraphQLModule } from '@nestjs/graphql';
import { MercuriusDriver, MercuriusDriverConfig } from '@nestjs/mercurius';

@Module({
  imports: [
    GraphQLModule.forRoot<MercuriusDriverConfig>({
      driver: MercuriusDriver,
      graphiql: true,
    }),
  ],
})
export class AppModule {}
```

> info **Petunjuk** Setelah aplikasi berjalan, buka browser Anda dan arahkan ke `http://localhost:3000/graphiql` untuk melihat [GraphiQL IDE](https://github.com/graphql/graphiql).

Method `forRoot()` menerima sebuah objek opsi, yang diteruskan ke instance driver yang mendasarinya. Lihat [opsi plugin Mercurius](https://github.com/mercurius-js/mercurius/blob/master/docs/api/options.md#plugin-options) untuk pengaturan yang tersedia.

> warning **Peringatan** Berbeda dengan Apollo Server, Mercurius tidak mengaktifkan pencegahan CSRF secara bawaan, dan `FastifyAdapter` mem-parse body `application/x-www-form-urlencoded`, sehingga form HTML biasa di situs lain dapat mengirimkan mutation dengan cookie pengguna. Jika Anda mengautentikasi request GraphQL dengan cookie, aktifkan [perlindungan CSRF](/security/csrf) milik Nest atau atur opsi [`csrfPrevention`](https://github.com/mercurius-js/mercurius/blob/master/docs/security/csrf-prevention.md) pada Mercurius.

#### Beberapa endpoint

Module `@nestjs/graphql` juga dapat melayani beberapa endpoint sekaligus, dan Anda menentukan module mana yang disertakan dalam endpoint mana. Secara bawaan, `GraphQLModule` mencari resolver di seluruh aplikasi. Untuk membatasi pemindaian ini ke subset module tertentu, gunakan property `include`.

```typescript
GraphQLModule.forRoot<ApolloDriverConfig>({
  driver: ApolloDriver,
  include: [CatsModule],
}),
```

Dalam pendekatan **code first**, opsi `include` hanya menentukan module mana yang dipindai untuk resolver. Tipe yang diberi decorator `@ObjectType()`, `@InputType()`, `@InterfaceType()`, `@ArgsType()`, atau didaftarkan melalui `registerEnumType()` / `createUnionType()` tetap masuk ke dalam setiap schema yang dihasilkan. Untuk membatasi cakupan tipe ke module tertentu, gunakan opsi `registerIn`:

```typescript
@ObjectType({ registerIn: () => CatsModule })
export class Cat {
  @Field()
  name: string;
}
```

Saat schema dibangun dengan `include: [CatsModule]`, hanya tipe yang ditetapkan ke `CatsModule` yang menjadi bagian darinya, dan tipe yang ditetapkan ke module lain akan dikecualikan. Tipe tanpa `registerIn` mempertahankan perilaku bawaannya dan tersedia di setiap schema yang merujuknya.

Opsi `registerIn` tersedia pada `@InputType()`, `@InterfaceType()`, dan `@ArgsType()`, serta `registerEnumType()` dan `createUnionType()`:

```typescript
@InputType({ registerIn: () => CatsModule })
export class CreateCatInput {
  @Field()
  name: string;
}

registerEnumType(CatBreed, {
  name: 'CatBreed',
  registerIn: () => CatsModule,
});

export const CatsUnion = createUnionType({
  name: 'CatsUnion',
  types: () => [Lion, Tiger] as const,
  registerIn: () => CatsModule,
});
```

> info **Petunjuk** Anda dapat meneruskan class module itu sendiri atau fungsi factory yang mengembalikannya. Sebaiknya gunakan bentuk factory (`() => CatsModule`) setiap kali tipe dan module saling merujuk: ini menunda resolusi module dan menghindari error yang disebabkan oleh impor melingkar (circular import).

#### Integrasi pihak ketiga

- [GraphQL Yoga](https://github.com/dotansimha/graphql-yoga)

#### Contoh

Sebuah [contoh Mercurius](https://github.com/nestjs/nest/tree/master/sample/33-graphql-mercurius) yang berfungsi tersedia di repository NestJS.
