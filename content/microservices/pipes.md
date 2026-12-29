### Pipe

Pipe microservice bekerja dengan cara yang sama seperti [pipe reguler](/pipes). Satu-satunya perbedaannya adalah pipe tersebut harus melempar `RpcException` alih-alih `HttpException`. Kecuali ditangani oleh exception filter kustom, sebuah `HttpException` yang dilempar selama penanganan pesan akan sampai ke klien sebagai pesan umum `Internal server error`.

> info **Petunjuk** Class `RpcException` diekspos dari package `@nestjs/microservices`.

#### Mengikat pipe

Contoh berikut menggunakan pipe bercakupan method yang diinstansiasi secara manual. Opsi `exceptionFactory` membuat `ValidationPipe` melempar `RpcException` alih-alih `BadRequestException` bawaannya. Seperti pada aplikasi berbasis HTTP, Anda juga dapat menggunakan pipe bercakupan controller (yaitu, awali class controller dengan decorator `@UsePipes()`).

```typescript
@@filename()
@UsePipes(new ValidationPipe({ exceptionFactory: (errors) => new RpcException(errors) }))
@MessagePattern({ cmd: 'sum' })
accumulate(data: number[]): number {
  return (data || []).reduce((a, b) => a + b);
}
@@switch
@UsePipes(new ValidationPipe({ exceptionFactory: (errors) => new RpcException(errors) }))
@MessagePattern({ cmd: 'sum' })
accumulate(data) {
  return (data || []).reduce((a, b) => a + b);
}
```

Decorator `@Payload()` juga menerima opsi `schema`, yang memungkinkan `StandardSchemaValidationPipe` (diekspor dari `@nestjs/common`) memvalidasi payload terhadap sebuah [Standard Schema](/application/validation#validasi-berbasis-schema) (misalnya, schema Zod). Konfigurasikan opsi `exceptionFactory`-nya dengan cara yang sama, sehingga kesalahan validasi dilempar sebagai `RpcException`:

```typescript
@@filename()
@UsePipes(new StandardSchemaValidationPipe({ exceptionFactory: (issues) => new RpcException(issues) }))
@MessagePattern({ cmd: 'sum' })
accumulate(@Payload({ schema: z.array(z.number()) }) data: number[]): number {
  return data.reduce((a, b) => a + b, 0);
}
@@switch
@UsePipes(new StandardSchemaValidationPipe({ exceptionFactory: (issues) => new RpcException(issues) }))
@Bind(Payload({ schema: z.array(z.number()) }))
@MessagePattern({ cmd: 'sum' })
accumulate(data) {
  return data.reduce((a, b) => a + b, 0);
}
```

> info **Petunjuk** Pipe global yang didaftarkan pada aplikasi HTTP utama tidak berlaku untuk microservice yang terhubung ke [aplikasi hibrida](/faq/hybrid-application) kecuali Anda mengatur opsi `inheritAppConfig`. Lihat [berbagi konfigurasi](/faq/hybrid-application#berbagi-konfigurasi).
