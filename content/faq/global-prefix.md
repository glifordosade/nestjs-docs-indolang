### Prefix global

Untuk menetapkan prefix bagi **setiap route** yang terdaftar di aplikasi HTTP, panggil method `setGlobalPrefix()` pada instance `INestApplication`.

```typescript
const app = await NestFactory.create(AppModule);
app.setGlobalPrefix('v1');
```

Untuk mengecualikan route dari prefix global, gunakan opsi `exclude`:

```typescript
app.setGlobalPrefix('v1', {
  exclude: [{ path: 'health', method: RequestMethod.GET }],
});
```

Sebagai alternatif, Anda dapat menentukan route sebagai string, yang mengecualikannya untuk setiap request method:

```typescript
app.setGlobalPrefix('v1', { exclude: ['cats'] });
```

> info **Petunjuk** Property `path` mendukung parameter wildcard melalui package [path-to-regexp](https://github.com/pillarjs/path-to-regexp#parameters). Tanda bintang wildcard polos (`*`) sudah deprecated; gunakan parameter (`:param`) atau wildcard bernama (`*splat`) sebagai gantinya. Wildcard bernama memerlukan setidaknya satu segmen tambahan, sehingga `health/*splat` mengecualikan `/health/status` tetapi tidak mengecualikan `/health` itu sendiri. Untuk mengecualikan keduanya, bungkus wildcard dalam tanda kurung kurawal: `health/{{ '{' }}*splat&#125;`.

#### Route yang dikecualikan dan request yang tidak cocok

Route yang dikecualikan didaftarkan di luar prefix, tetapi Nest tetap menangani request ke route tersebut yang tidak cocok dengan handler mana pun. Misalnya, dengan `exclude: ['health']` dan hanya satu handler `GET /health`, request `POST /health` akan melewati exception filter Anda dan mendapatkan response `404` standar dari Nest.

Dengan adapter Express, request ke path yang tidak berada di bawah prefix maupun tidak dikecualikan tidak pernah mencapai Nest: Express menjawabnya dengan halaman `404` default-nya. Adapter Fastify meneruskan setiap request yang tidak cocok ke Nest.

> info **Petunjuk** Dengan [URI versioning](/http/versioning) yang diaktifkan, pengecualian dicocokkan tanpa segmen versi, dan route yang dikecualikan tetap mempertahankannya. Misalnya, `exclude: ['health']` dengan `defaultVersion: '1'` menyajikan route tersebut di `/v1/health`.
