### Ekstensi

> warning **Peringatan** Bab ini hanya berlaku untuk pendekatan code first.

Ekstensi adalah **fitur tingkat lanjut berlevel rendah** yang memungkinkan Anda mendefinisikan data arbitrer di dalam konfigurasi tipe. Melampirkan metadata kustom pada field tertentu memungkinkan Anda membangun solusi yang lebih canggih dan generik. Misalnya, dengan ekstensi, Anda dapat mendefinisikan peran (role) yang diperlukan untuk mengakses field tertentu. Kode Anda dapat membaca peran-peran tersebut saat runtime untuk menentukan apakah pemanggil memiliki izin yang cukup untuk mengambil field tertentu.

#### Menambahkan metadata kustom

Untuk melampirkan metadata kustom pada sebuah field, gunakan decorator `@Extensions()` yang diekspor dari package `@nestjs/graphql`:

```typescript
@Field()
@Extensions({ role: Role.ADMIN })
password: string;
```

Pada contoh di atas, kita menetapkan nilai `Role.ADMIN` ke property metadata `role`. `Role` adalah enum TypeScript yang mengelompokkan semua peran pengguna yang tersedia di sistem kita.

Selain pada field, Anda dapat menggunakan decorator `@Extensions()` pada tingkat class dan tingkat method (misalnya, pada sebuah query handler).

#### Menggunakan metadata kustom

Logika yang menggunakan metadata kustom dapat dibuat sekompleks yang diperlukan. Misalnya, Anda dapat membuat interceptor yang menyimpan atau mencatat event per pemanggilan method, atau [field middleware](/graphql/field-middleware) yang mencocokkan peran yang diperlukan untuk mengambil suatu field dengan izin pemanggil (sistem izin tingkat field).

Sebagai ilustrasi, mari kita definisikan `checkRoleMiddleware` yang membandingkan peran pengguna (di-hardcode di sini) dengan peran yang diperlukan untuk mengakses field target:

```typescript
export const checkRoleMiddleware: FieldMiddleware = async (
  ctx: MiddlewareContext,
  next: NextFn,
) => {
  const info = ctx.info!;
  const { extensions } = info.parentType.getFields()[info.fieldName];

  /**
   * In a real-world application, the "userRole" variable
   * should represent the caller's (user) role (e.g., read from "ctx.context").
   */
  const userRole = Role.USER;
  if (userRole !== extensions.role) {
    // or "return null" to hide the value instead
    throw new ForbiddenException(
      `User does not have sufficient permissions to access "${info.fieldName}" field.`,
    );
  }
  return next();
};
```

Setelah ini siap, daftarkan middleware tersebut untuk field `password`:

```typescript
@Field({ middleware: [checkRoleMiddleware] })
@Extensions({ role: Role.ADMIN })
password: string;
```
