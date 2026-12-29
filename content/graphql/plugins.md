### Plugin dengan Apollo

Plugin memungkinkan Anda memperluas fungsionalitas inti Apollo Server dengan menjalankan operasi kustom sebagai respons terhadap event tertentu. Event ini sesuai dengan masing-masing fase dalam lifecycle request GraphQL, serta startup Apollo Server itu sendiri (lihat [plugin](https://www.apollographql.com/docs/apollo-server/integrations/plugins/) pada dokumentasi Apollo). Sebagai contoh, plugin logging dasar dapat mencatat string query GraphQL dari setiap request yang dikirim ke Apollo Server.

#### Plugin kustom

Untuk membuat plugin, deklarasikan sebuah class yang dianotasikan dengan decorator `@Plugin()`, yang diekspor dari package `@nestjs/apollo`. Untuk pelengkapan otomatis kode yang lebih baik, implementasikan juga interface `ApolloServerPlugin` dari package `@apollo/server`.

```typescript
import { ApolloServerPlugin, GraphQLRequestListener } from '@apollo/server';
import { Plugin } from '@nestjs/apollo';

@Plugin()
export class LoggingPlugin implements ApolloServerPlugin {
  async requestDidStart(): Promise<GraphQLRequestListener<any>> {
    console.log('Request started');
    return {
      async willSendResponse() {
        console.log('Will send response');
      },
    };
  }
}
```

Setelah itu, daftarkan `LoggingPlugin` sebagai provider:

```typescript
@Module({
  providers: [LoggingPlugin],
})
export class CommonModule {}
```

Nest secara otomatis membuat instance plugin tersebut dan menerapkannya ke Apollo Server.

#### Menggunakan plugin eksternal

Apollo Server menyediakan beberapa plugin secara bawaan. Untuk menggunakan plugin yang sudah ada, impor plugin tersebut dan tambahkan ke array `plugins`:

```typescript
import { ApolloServerPluginCacheControl } from '@apollo/server/plugin/cacheControl';

GraphQLModule.forRoot({
  // ...
  plugins: [ApolloServerPluginCacheControl({ defaultMaxAge: 5 })],
}),
```

> info **Petunjuk** Plugin `ApolloServerPluginCacheControl` diekspor dari entry point `@apollo/server/plugin/cacheControl` pada package `@apollo/server`.

#### Plugin dengan Mercurius

Beberapa plugin Fastify khusus Mercurius yang sudah ada harus dimuat setelah plugin Mercurius di dalam pohon plugin (lihat [plugin](https://mercurius.dev/#/docs/plugins) pada dokumentasi Mercurius).

> warning **Peringatan** [mercurius-upload](https://github.com/mercurius-js/mercurius-upload) adalah pengecualian: daftarkan di berkas utama.

Untuk keperluan ini, `MercuriusDriver` menyediakan opsi konfigurasi opsional `plugins`. Opsi ini menerima array objek dengan dua property: `plugin` dan `options`-nya. Misalnya, mendaftarkan [plugin cache](https://github.com/mercurius-js/cache) terlihat seperti berikut:

```typescript
GraphQLModule.forRoot({
  driver: MercuriusDriver,
  // ...
  plugins: [
    {
      plugin: cache,
      options: {
        ttl: 10,
        policy: {
          Query: {
            add: true
          }
        }
      },
    }
  ]
}),
```
