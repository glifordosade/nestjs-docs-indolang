### Exception filter

Satu-satunya perbedaan antara lapisan [exception filter](/exception-filters) HTTP dan lapisan microservice yang sesuai adalah bahwa microservice harus melempar `RpcException` alih-alih `HttpException`.

```typescript
throw new RpcException('Invalid credentials.');
```

> info **Petunjuk** Class `RpcException` diimpor dari package `@nestjs/microservices`.

Nest menangani exception yang dilempar dan mengembalikan objek `error` dengan struktur berikut:

```json
{
  "status": "error",
  "message": "Invalid credentials."
}
```

Jika Anda meneruskan sebuah objek ke konstruktor `RpcException` alih-alih string, Nest akan mengembalikan objek tersebut apa adanya.

> warning **Peringatan** Sebuah event handler tidak memiliki stream response. Error yang dilempar ulang oleh filter untuk handler `@EventPattern()` tidak pernah sampai ke producer, jadi tangani error tersebut di dalam filter.

#### Filter

Exception filter microservice berperilaku seperti exception filter HTTP, dengan satu perbedaan: method `catch()` harus mengembalikan `Observable`.

```typescript
@@filename(rpc-exception.filter)
import { Catch, RpcExceptionFilter, ArgumentsHost } from '@nestjs/common';
import { Observable, throwError } from 'rxjs';
import { RpcException } from '@nestjs/microservices';

@Catch(RpcException)
export class ExceptionFilter implements RpcExceptionFilter<RpcException> {
  catch(exception: RpcException, host: ArgumentsHost): Observable<any> {
    return throwError(() => exception.getError());
  }
}
@@switch
import { Catch } from '@nestjs/common';
import { throwError } from 'rxjs';
import { RpcException } from '@nestjs/microservices';

@Catch(RpcException)
export class ExceptionFilter {
  catch(exception, host) {
    return throwError(() => exception.getError());
  }
}
```

> warning **Peringatan** Global exception filter yang didaftarkan pada aplikasi HTTP utama tidak berlaku untuk microservice yang terhubung ke [aplikasi hibrida](/faq/hybrid-application) kecuali Anda mengatur opsi `inheritAppConfig`. Lihat [berbagi konfigurasi](/faq/hybrid-application#berbagi-konfigurasi).

Contoh berikut menggunakan filter berskala method yang diinstansiasi secara manual. Seperti pada aplikasi berbasis HTTP, Anda juga dapat menggunakan filter berskala controller (yaitu menambahkan decorator `@UseFilters()` sebelum class controller).

```typescript
@@filename()
@UseFilters(new ExceptionFilter())
@MessagePattern({ cmd: 'sum' })
accumulate(data: number[]): number {
  return (data || []).reduce((a, b) => a + b);
}
@@switch
@UseFilters(new ExceptionFilter())
@MessagePattern({ cmd: 'sum' })
accumulate(data) {
  return (data || []).reduce((a, b) => a + b);
}
```

#### Pewarisan

Biasanya, Anda akan membuat exception filter yang sepenuhnya dikustomisasi sesuai dengan kebutuhan aplikasi Anda. Namun, dalam beberapa kasus, Anda mungkin ingin memperluas **exception filter inti** dan meng-override perilakunya berdasarkan faktor-faktor tertentu.

Untuk mendelegasikan pemrosesan exception ke filter dasar, warisi `BaseRpcExceptionFilter` dan panggil method `catch()` yang diwarisi.

```typescript
@@filename()
import { Catch, ArgumentsHost } from '@nestjs/common';
import { BaseRpcExceptionFilter } from '@nestjs/microservices';

@Catch()
export class AllExceptionsFilter extends BaseRpcExceptionFilter {
  catch(exception: any, host: ArgumentsHost) {
    return super.catch(exception, host);
  }
}
@@switch
import { Catch } from '@nestjs/common';
import { BaseRpcExceptionFilter } from '@nestjs/microservices';

@Catch()
export class AllExceptionsFilter extends BaseRpcExceptionFilter {
  catch(exception, host) {
    return super.catch(exception, host);
  }
}
```

Implementasi di atas hanyalah kerangka yang mendemonstrasikan pendekatan tersebut. Implementasi exception filter hasil perluasan Anda akan menyertakan **logika bisnis** Anda sendiri (misalnya menangani berbagai kondisi).
