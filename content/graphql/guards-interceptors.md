### Fitur lainnya

Di dunia GraphQL, terdapat banyak perdebatan mengenai cara menangani aspek seperti **autentikasi** atau **efek samping** dari sebuah operasi. Sebagian menanganinya di dalam logika bisnis, sebagian menggunakan higher-order function untuk memperkaya query dan mutation dengan logika otorisasi, dan sebagian lainnya menggunakan [schema directives](https://www.apollographql.com/docs/apollo-server/schema/directives/). Tidak ada satu jawaban yang cocok untuk semua kasus.

Nest membantu menangani aspek-aspek ini dengan fitur lintas platformnya, seperti [guard](/guards) dan [interceptor](/interceptors). Tujuannya adalah mengurangi redundansi dan menyediakan perkakas yang membantu Anda membuat aplikasi yang terstruktur dengan baik, mudah dibaca, dan konsisten.

#### Ringkasan

Anda dapat menggunakan [guard](/guards), [interceptor](/interceptors), [filter](/exception-filters), dan [pipe](/pipes) standar dengan GraphQL dengan cara yang sama seperti pada aplikasi RESTful lainnya. Anda juga dapat membuat decorator sendiri menggunakan fitur [custom decorator](/custom-decorators). Perhatikan handler query GraphQL berikut:

```typescript
@Query('author')
@UseGuards(AuthGuard)
async getAuthor(@Args('id', ParseIntPipe) id: number) {
  return this.authorsService.findOneById(id);
}
```

GraphQL bekerja dengan guard dan pipe dengan cara yang sama seperti handler HTTP REST. Artinya, Anda dapat memindahkan logika autentikasi ke dalam sebuah guard, dan bahkan menggunakan kembali class guard yang sama di seluruh API REST dan GraphQL. Interceptor bekerja dengan cara yang sama di kedua jenis aplikasi tersebut:

```typescript
@Mutation()
@UseInterceptors(EventsInterceptor)
async upvotePost(@Args('postId') postId: number) {
  return this.postsService.upvoteById({ id: postId });
}
```

#### Konteks eksekusi

Karena GraphQL menerima tipe data yang berbeda pada request yang masuk, [konteks eksekusi](/fundamentals/execution-context) yang diterima oleh guard dan interceptor berbeda antara GraphQL dan REST. Resolver GraphQL memiliki serangkaian argumen yang berbeda: `root`, `args`, `context`, dan `info`. Oleh karena itu, guard dan interceptor harus mengubah `ExecutionContext` generik menjadi `GqlExecutionContext`:

```typescript
import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { GqlExecutionContext } from '@nestjs/graphql';

@Injectable()
export class AuthGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const ctx = GqlExecutionContext.create(context);
    return true;
  }
}
```

Objek yang dikembalikan oleh `GqlExecutionContext.create()` mengekspos method **get** untuk setiap argumen resolver GraphQL (misalnya, `getArgs()`, `getContext()`, dll.). Setelah mengubah konteks, Anda dapat mengambil argumen GraphQL apa pun untuk request saat ini.

#### Exception filter

[Exception filter](/exception-filters) standar Nest juga kompatibel dengan aplikasi GraphQL. Sama seperti `ExecutionContext`, aplikasi GraphQL harus mengubah objek `ArgumentsHost` menjadi objek `GqlArgumentsHost`:

```typescript
@Catch(HttpException)
export class HttpExceptionFilter implements GqlExceptionFilter {
  catch(exception: HttpException, host: ArgumentsHost) {
    const gqlHost = GqlArgumentsHost.create(host);
    return exception;
  }
}
```

> info **Petunjuk** Baik `GqlExceptionFilter` maupun `GqlArgumentsHost` diimpor dari package `@nestjs/graphql`.

Berbeda dengan kasus REST, Anda tidak menggunakan objek `response` bawaan untuk menghasilkan response.

#### Custom decorator

Seperti yang telah disebutkan, fitur [custom decorator](/custom-decorators) bekerja sebagaimana mestinya dengan resolver GraphQL:

```typescript
export const User = createParamDecorator(
  (data: unknown, ctx: ExecutionContext) =>
    GqlExecutionContext.create(ctx).getContext().user,
);
```

Gunakan custom decorator `@User()` sebagai berikut:

```typescript
@Mutation()
async upvotePost(
  @User() user: UserEntity,
  @Args('postId') postId: number,
) {}
```

> info **Petunjuk** Contoh di atas mengasumsikan bahwa objek `user` telah ditetapkan ke konteks aplikasi GraphQL Anda.

#### Menjalankan enhancer di level field resolver

Dalam konteks GraphQL, Nest secara default tidak menjalankan **enhancer** (nama umum untuk interceptor, guard, dan filter) di level field (lihat [issue GitHub ini](https://github.com/nestjs/graphql/issues/320#issuecomment-511193229)): semuanya hanya dijalankan untuk method `@Query()`/`@Mutation()` tingkat atas. Untuk membuat Nest menjalankan interceptor, guard, atau filter pada method yang dianotasi dengan `@ResolveField()`, atur opsi `fieldResolverEnhancers` di `GqlModuleOptions`. Teruskan daftar `'interceptors'`, `'guards'`, dan/atau `'filters'` sesuai kebutuhan:

```typescript
GraphQLModule.forRoot({
  fieldResolverEnhancers: ['interceptors']
}),
```

> warning **Peringatan** Mengaktifkan enhancer untuk field resolver dapat menyebabkan masalah performa saat Anda mengembalikan banyak record dan field resolver Anda dijalankan ribuan kali. Karena alasan ini, saat mengaktifkan `fieldResolverEnhancers`, lewati enhancer yang tidak benar-benar diperlukan untuk field resolver Anda. Anda dapat melakukannya dengan fungsi helper berikut:

```typescript
export function isResolvingGraphQLField(context: ExecutionContext): boolean {
  if (context.getType<GqlContextType>() === 'graphql') {
    const gqlContext = GqlExecutionContext.create(context);
    const info = gqlContext.getInfo();
    const parentType = info.parentType.name;
    return parentType !== 'Query' && parentType !== 'Mutation';
  }
  return false;
}
```

#### Membuat custom driver

Nest menyediakan dua driver resmi secara bawaan, yaitu `@nestjs/apollo` dan `@nestjs/mercurius`, serta API untuk membangun **custom driver** baru. Dengan custom driver, Anda dapat mengintegrasikan library GraphQL apa pun, atau memperluas integrasi yang sudah ada dengan fitur tambahan.

Misalnya, untuk mengintegrasikan package [`graphql-http`](https://github.com/graphql/graphql-http), Anda dapat membuat class driver berikut. Pada saat `start()` dipanggil, Nest sudah menghasilkan schema dan meneruskannya melalui property `schema` pada objek opsi:

```typescript
import { AbstractGraphQLDriver, GqlModuleOptions } from '@nestjs/graphql';
import { createHandler } from 'graphql-http/lib/use/express';

class ExpressGraphQLDriver extends AbstractGraphQLDriver {
  async start(options: GqlModuleOptions<any>): Promise<void> {
    const { httpAdapter } = this.httpAdapterHost;
    httpAdapter.use('/graphql', createHandler({ schema: options.schema! }));
  }

  async stop() {}
}
```

Lalu gunakan sebagai berikut:

```typescript
GraphQLModule.forRoot({
  driver: ExpressGraphQLDriver,
});
```
