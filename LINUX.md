# نصب دنگشار روی سرور لینوکسی

## نصب با دامنه و HTTPS

برای یک سرور مستقل با **Docker Engine و افزونهٔ Docker Compose v2**. روی میزبان نیازی به نصب Node.js، npm، SQLite یا Wrangler نیست. کاربری که دستورها را اجرا می‌کند باید اجازهٔ اجرای Docker داشته باشد. برای نصب Docker، [دستورالعمل توزیع لینوکس خود](https://docs.docker.com/engine/install/) را ببینید.

۱. رکورد `A` دامنه را به IPv4 سرور وصل کنید. اگر رکورد `AAAA` دارید، باید به IPv6 همین سرور برسد. پورت‌های TCP `80` و `443` باید آزاد و از اینترنت قابل دسترس باشند. برای بار اول، دسترسی خروجی به رجیستری Docker و مرجع صدور گواهی هم لازم است.

۲. فایل `dongshar-linux.tar.gz` را روی سرور کپی کنید. از پوشه‌ای که فایل در آن است اجرا کنید (دامنهٔ نمونه را تغییر دهید):

```sh
tar -xzf dongshar-linux.tar.gz
cd dongshar
sh linux.sh dong.example.com
```

۳. `https://dong.example.com` را باز کنید و حساب بسازید. Caddy گواهی HTTPS را می‌گیرد و تمدید می‌کند. آماده شدن گواهی در اولین اجرا ممکن است کمی طول بکشد. نشانی `https://dong.example.com/api/health` باید `{"status":"ok"}` برگرداند.

## نگهداری

- **اطلاعات و راه‌اندازی مجدد:** داده‌های SQLite در volume با نام `dongshar-linux_dong-data` و گواهی‌ها در volume جدا هستند. هر دو سرویس بعد از راه‌اندازی مجدد Docker خودکار بالا می‌آیند، مگر اینکه دستی متوقف شده باشند.
- **به‌روزرسانی:** ابتدا از بانک پشتیبان بگیرید. بستهٔ جدید را استخراج و همان دستور `sh linux.sh دامنه` را اجرا کنید. نام پروژهٔ Compose ثابت است؛ برنامه از همان volume استفاده می‌کند و مهاجرت‌های جدید هنگام شروع اجرا می‌شوند. از `down -v` استفاده نکنید؛ volumeها را حذف می‌کند.
- **مشاهدهٔ وضعیت و لاگ‌ها:** در پوشهٔ نصب اجرا کنید:

  ```sh
  docker ps --filter label=com.docker.compose.project=dongshar-linux
  docker compose -p dongshar-linux logs --tail=100 dongshar
  docker logs --tail=100 dongshar-linux-gateway-1
  ```

- **بکاپ کل سرور:** از داخل پوشهٔ نصب، دستورهای زیر یک snapshot سازگار از بانک در زمان اجرای برنامه می‌گیرند. فایل خروجی شامل همهٔ حساب‌هاست و باید خارج از سرور، خصوصی نگهداری شود.

  ```sh
  umask 077
  stamp=$(date +%Y%m%d-%H%M%S)
  docker compose -p dongshar-linux exec -T dongshar node --input-type=module -e \
    "import {DatabaseSync} from 'node:sqlite'; const db=new DatabaseSync('/data/dong.db'); db.exec(\"VACUUM INTO '/tmp/dong-$stamp.sqlite'\"); db.close()" &&
  docker compose -p dongshar-linux cp "dongshar:/tmp/dong-$stamp.sqlite" "./dong-$stamp.sqlite" &&
  chmod 600 "./dong-$stamp.sqlite" &&
  docker compose -p dongshar-linux exec -T dongshar rm "/tmp/dong-$stamp.sqlite"
  ```

- **انتقال یک حساب:** برای انتقال دفترها بین دو کاربر، در تنظیمات برنامه از «دانلود بکاپ کامل» و «ورود از فایل بکاپ» استفاده کنید.
- **ایمیل (اختیاری):** متغیرهای `RESEND_API_KEY` و `EMAIL_FROM` یا تنظیمات Gmail (`EMAIL_PROVIDER=gmail`، `GMAIL_CLIENT_ID`، `GMAIL_CLIENT_SECRET`، `GMAIL_REFRESH_TOKEN` و `GMAIL_SENDER`) را در فایل `.env` کنار `docker-compose.yml` بگذارید، دسترسی فایل را `600` کنید و دستور نصب را دوباره اجرا کنید. برنامه بدون این تنظیمات هم کار می‌کند.
- **سرور دارای Coolify یا وب‌سرور فعال:** نصب مستقل بالا پورت‌های ۸۰ و ۴۴۳ را می‌گیرد. در Coolify فقط `docker-compose.yml` را مستقر کنید و دامنه را به پورت داخلی `3000` بدهید. اگر از قبل یک نصب فعال دارید، نام پروژه و volume همان نصب را حفظ کنید؛ نصب مستقل بانک جداگانه می‌سازد.

## ساخت بسته از سورس

روی ماشین توسعه، در مخزن پروژه `npm run package:linux` را اجرا کنید (نیازمند Node.js، Git و tar). خروجی `dist/dongshar-linux.tar.gz` است. این بسته سورس اجرایی، رابط فارسی و فونت‌ها، مهاجرت‌ها، تنظیمات Docker و این راهنما را دارد. حساب‌ها، پایگاه‌دادهٔ محلی، کلیدها و نسخه‌های آرشیوی همراه بسته نیستند.
