### Keamanan

Untuk mendefinisikan mekanisme keamanan yang digunakan oleh suatu operasi tertentu, terapkan decorator `@ApiSecurity()`:

```typescript
@ApiSecurity('basic')
@Controller('cats')
export class CatsController {}
```

Sebelum menjalankan aplikasi Anda, tambahkan definisi keamanan ke dokumen dasar Anda menggunakan `DocumentBuilder`:

```typescript
const options = new DocumentBuilder().addSecurity('basic', {
  type: 'http',
  scheme: 'basic',
});
```

Teknik autentikasi paling populer (misalnya, `basic` dan `bearer`) sudah tersedia secara bawaan, sehingga Anda tidak perlu mendefinisikan mekanisme keamanannya secara manual seperti yang ditunjukkan di atas.

#### Autentikasi Basic

Untuk mengaktifkan autentikasi basic, gunakan `@ApiBasicAuth()`:

```typescript
@ApiBasicAuth()
@Controller('cats')
export class CatsController {}
```

Sebelum menjalankan aplikasi Anda, tambahkan definisi keamanan ke dokumen dasar Anda menggunakan `DocumentBuilder`:

```typescript
const options = new DocumentBuilder().addBasicAuth();
```

#### Autentikasi Bearer

Untuk mengaktifkan autentikasi bearer, gunakan `@ApiBearerAuth()`:

```typescript
@ApiBearerAuth()
@Controller('cats')
export class CatsController {}
```

Sebelum menjalankan aplikasi Anda, tambahkan definisi keamanan ke dokumen dasar Anda menggunakan `DocumentBuilder`:

```typescript
const options = new DocumentBuilder().addBearerAuth();
```

#### Autentikasi OAuth2

Untuk mengaktifkan OAuth2, gunakan `@ApiOAuth2()`:

```typescript
@ApiOAuth2(['pets:write'])
@Controller('cats')
export class CatsController {}
```

Sebelum menjalankan aplikasi Anda, tambahkan definisi keamanan ke dokumen dasar Anda menggunakan `DocumentBuilder`:

```typescript
const options = new DocumentBuilder().addOAuth2();
```

#### Autentikasi Cookie

Untuk mengaktifkan autentikasi cookie, gunakan `@ApiCookieAuth()`:

```typescript
@ApiCookieAuth()
@Controller('cats')
export class CatsController {}
```

Sebelum menjalankan aplikasi Anda, tambahkan definisi keamanan ke dokumen dasar Anda menggunakan `DocumentBuilder`:

```typescript
const options = new DocumentBuilder().addCookieAuth('optional-session-id');
```
