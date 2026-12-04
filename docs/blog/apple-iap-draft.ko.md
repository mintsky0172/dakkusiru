# Expo 앱 다꾸시루에 애플 인앱결제 붙이기: 결제 성공에서 코인 지급까지

다꾸시루는 스티커와 배경으로 디지털 다꾸를 만드는 앱이다. 상점에서 팩을 구매할 때 사용할 코인을 충전할 수 있도록 애플 인앱결제를 연결했다.

처음에는 결제창을 띄우고 성공 콜백에서 코인만 더하면 되는 줄 알았다. 하지만 실제로는 결제가 성공한 뒤가 더 중요했다. 결제는 됐는데 서버 검증에 실패하면 어떻게 할지, 같은 거래를 여러 번 처리하면 코인이 중복 지급되지 않을지, 로그인하지 않은 사용자의 결제를 누구에게 연결할지까지 정해야 했다.

이 글은 다꾸시루의 실제 구현을 기준으로 그 과정을 정리한 기록이다. 사용한 기술은 Expo, React Native, `expo-iap`, Supabase Auth, PostgreSQL, Supabase Edge Functions다.

> 2026년 10월 16일 기준으로 실기기 Sandbox 결제, 코인 지급, 재시도 시 중복 지급 방지, 앱 재실행 후 잔액 유지를 확인했다. 앱 심사 통과나 운영 결제까지 완료했다는 의미는 아니다. 아래 코드는 실제 파일의 일부이며, 별도 설명이 없는 코드 블록은 원문 그대로 발췌했다.

## 1. 결제 상품부터 정리하기

다꾸시루의 충전 상품은 반복해서 구매할 수 있는 코인 상품이다. App Store Connect에는 소모성 상품으로 등록했다.

| 상품 ID | 지급 코인 |
|---|---:|
| `dakkusiru.coin_1000` | 1,000 |
| `dakkusiru.coin_3000` | 3,000 |
| `dakkusiru.coin_5000` | 5,500 |
| `dakkusiru.coin_10000` | 11,500 |

5,000코인과 10,000코인 상품에는 보너스가 포함된다. 그래서 상품 ID의 숫자를 그대로 지급량으로 사용하지 않고, 서버에서 상품별 지급량을 따로 정의했다.

준비 과정에서는 앱의 Bundle ID와 App Store Connect의 앱 등록을 맞추고, 상품 ID·가격·표시 정보·심사 정보를 입력했다. 서버에서 Apple API를 호출할 수 있도록 In-App Purchase 키도 준비했다.

설정 항목은 바뀔 수 있으므로 세부 절차는 [Apple의 인앱결제 설정 안내](https://developer.apple.com/help/app-store-connect/configure-in-app-purchase-settings/overview-for-configuring-in-app-purchases/)를 함께 확인하는 편이 좋다.

## 2. 결제와 코인 지급을 분리했다

구현의 중심은 다음 흐름이다.

```text
앱에서 Apple 결제 요청
  → 구매 결과의 거래 ID를 서버에 전달
  → 서버에서 Apple 거래 조회
  → 서명·인증서·거래 내용·소유권 검증
  → DB에서 지급 기록과 잔액을 함께 반영
  → 앱에 서버 잔액 반환
  → 앱에서 finishTransaction 호출
```

앱의 결제 성공 콜백만으로 코인을 지급하지 않는다. 앱은 검증을 요청하고 결과를 표시하며, 실제 지급 여부와 지급량은 서버에서 결정한다.

이름은 ‘영수증 검증’이라고 부르고 있지만, 현재 구현은 앱이 기존 형태의 영수증 전체를 보내는 방식이 아니다. 거래 ID를 받아 App Store Server API에서 거래를 조회하고, 응답의 서명된 거래 정보를 검증한다. 사용한 API는 [Get Transaction Info](https://developer.apple.com/documentation/appstoreserverapi/get-transaction-info)다.

## 3. 게스트 결제도 사용자 ID에 연결하기

다꾸시루는 로그인하지 않은 상태에서도 사용할 수 있도록 만들었다. 여기서 게스트는 사용자 식별 정보가 아예 없는 상태가 아니라, Supabase 익명 인증으로 사용자 ID를 가진 상태다.

`src/services/packAcquisitionService.ts`의 `ensureShopSession()`은 기존 세션이 있으면 사용하고, 없으면 익명 로그인을 진행한다. 실제 함수 안에서 익명 로그인을 실행하는 부분은 다음과 같다.

```ts
    guestRequest = (async () => {
      const { error } = await supabase.auth.signInAnonymously();
      if (error) throw error;
    })().finally(() => { guestRequest = null; });
```

이렇게 얻은 사용자 UUID는 결제를 요청할 때 `appAccountToken`으로 전달한다. Apple은 [appAccountToken](https://developer.apple.com/documentation/storekit/product/purchaseoption/appaccounttoken(_:))을 앱의 사용자와 거래를 연결하는 데 사용할 수 있도록 제공한다.

다만 토큰을 넣었다고 소유권 확인이 끝나는 것은 아니다. 서버에서는 검증된 거래의 토큰과 요청 사용자를 확인하고, 게스트에서 일반 계정으로 이전된 경우에는 DB의 이전 기록을 따라 지급 대상을 찾는다. 관계없는 사용자가 다른 사람의 거래 ID를 제출하면 거부한다.

익명 사용자 ID도 만능 복구 수단은 아니다. 로그인이나 계정 연결 없이 익명 세션을 잃는 상황은 별도로 고려해야 한다.

## 4. 앱에서는 결제를 요청하고, 서버 지급 후 거래를 완료한다

`src/app/coin.tsx`에서는 `expo-iap`의 `useIAP`를 사용한다. 스토어에 연결된 뒤 등록한 상품 ID로 상품을 조회하고, 화면 가격에는 조회 결과의 `displayPrice`를 우선 표시한다.

결제 요청의 핵심 부분은 다음과 같다.

```ts
      await requestPurchase({ type: "in-app", request: { apple: {
        sku: selectedProduct.productId,
        appAccountToken: session.user.id,
        quantity: 1,
        andDangerouslyFinishTransactionAutomatically: false,
      } } });
```

자동 거래 완료를 끈 이유는 서버가 코인을 지급하기 전에 거래를 완료하지 않기 위해서다. 구매 성공 콜백에서는 `completePurchase()`를 호출하고, 그 안에서 서버 검증을 먼저 요청한다.

같은 파일의 실제 처리 순서는 다음과 같다.

```ts
      const result = await verifyAppleCoinPurchase(transactionId, purchase.productId);
      if (result.userId === await currentShopUserId()) {
        useCoinStore.setState({ balance: result.balance, isLoaded: true });
      }
      // The store transaction is finished only after the server persisted credit.
      await finishTransaction({ purchase, isConsumable: true });
      await loadCoins();
```

클라이언트에서 기존 잔액에 상품 코인을 직접 더하지 않고, 서버가 반환한 잔액을 사용한다. 검증 요청 중 계정이 바뀌었다면 이전 사용자의 잔액을 현재 화면에 넣지 않도록 사용자 ID도 비교한다.

서버 검증이나 지급에 실패하면 `finishTransaction()`까지 도달하지 않는다. 반대로 지급은 성공했는데 거래 완료 호출만 실패할 수도 있으므로, 서버에는 재시도를 받아도 중복 지급하지 않는 처리가 필요하다. 거래 완료의 의미는 [Apple의 finish() 문서](https://developer.apple.com/documentation/storekit/transaction/finish())에서도 확인할 수 있다.

## 5. 서버가 Apple 거래를 직접 조회하고 검증하기

`src/services/iap/billing.ts`에서 보내는 구매 정보는 플랫폼, 거래 ID, 상품 ID다. 원하는 코인 수나 지급받을 사용자 ID를 요청 본문에 넣지 않는다.

```ts
  const { data, userId } = await requestBilling("POST", { platform: "ios", transactionId, productId });
```

이 요청에는 Supabase 사용자 액세스 토큰이 함께 실린다. Edge Function은 `auth.getUser()`로 요청 사용자를 확인한다. 앱에서 로그인 화면을 거치지 않았어도 익명 인증 세션은 필요하다.

`supabase/functions/verify-coin-purchase/apple-api.ts`에서는 서버의 `.p8` 개인 키로 API 인증 JWT를 만들고, 설정된 환경에 맞는 Apple 서버에 요청한다.

```ts
  const token = await new SignJWT({ bid: config.bundleId })
    .setProtectedHeader({ alg: "ES256", kid: config.keyId, typ: "JWT" })
    .setIssuer(config.issuerId).setAudience("appstoreconnect-v1")
    .setIssuedAt().setExpirationTime("5m").sign(config.key);
```

여기서 두 가지 서명을 구분해야 했다. 내가 만드는 JWT는 **Apple API에 접근하기 위한 인증**이다. Apple이 반환한 거래 정보의 서명을 검증하는 것은 **거래 데이터의 신뢰성을 확인하는 별도 단계**다.

`.p8` 개인 키와 service-role 키는 서버 Secrets에만 두었다. `EXPO_PUBLIC_*` 환경변수나 앱 코드에 넣지 않는다. Apple 루트 인증서는 공개 자료이지만, 어떤 루트를 신뢰할지도 서버 설정에서 관리한다.

함수의 진입점인 `index.ts`에서는 거래 조회 이후 다음 순서로 처리한다.

```ts
    const signedTransaction = await lookupAppleTransaction(config, body.transactionId);
    stage = "APPLE_SIGNATURE";
    const transaction = await config.verifier.verifyAndDecodeTransaction(signedTransaction);
    stage = "APPLE_TRANSACTION";
    const verified = validateAppleTransaction(transaction, { transactionId: body.transactionId, productId: body.productId, bundleId: config.bundleId, environment: config.environment });
```

서명 검증 후에는 번들 ID, 상품 ID, 거래 ID, Sandbox/Production 환경, 소모성 상품 여부, 취소·환불 정보, 구매 수량, 계정 토큰 형식을 확인한다. 서명된 데이터라고 해서 우리 앱의 코인 상품에 맞는 거래라는 보장까지 생기는 것은 아니기 때문이다.

## 6. 중복 지급은 DB에서 막았다

앱에서도 처리 중인 거래 ID를 `Set`으로 관리하지만, 앱을 재실행하면 메모리 상태는 사라진다. 중복 지급을 막는 최종 기준은 DB다.

`verified_coin_credits` 테이블은 `transaction_id`를 기본 키로 사용한다. `202610150003_verified_apple_coins.sql`의 지급 함수에서는 환경과 거래 ID로 지급 키를 만들고, 지급 기록이 새로 들어갔을 때만 잔액을 증가시킨다.

```sql
  v_key := 'apple:' || p_environment || ':' || p_transaction_id;
  insert into public.verified_coin_credits(transaction_id, user_id, amount)
    values(v_key, p_owner, v_amount) on conflict do nothing;
  v_inserted := found;
  if v_inserted then
    insert into public.coin_wallets(user_id, balance) values(v_user, v_amount)
      on conflict(user_id) do update set balance = coin_wallets.balance + excluded.balance;
```

이 코드는 지급 함수의 일부다. 전체 함수에는 계정 이전 확인, 잠금, 기존 지급 기록의 소유자·금액 일치 검사도 포함돼 있다. 이 조각만으로 전체 지급 검증을 대신할 수는 없다.

지급 기록 저장과 잔액 갱신은 하나의 DB 트랜잭션에서 처리된다. 같은 거래로 요청이 다시 들어오면 추가 지급 없이 기존 잔액과 `alreadyCredited` 결과를 반환한다. 지급 함수의 실행 권한도 일반 사용자에게 열지 않고 service-role로 제한했다.

여기서 중요한 것은 같은 상품을 다시 사는 것과 같은 거래를 다시 처리하는 것을 구분하는 것이다. 코인은 소모성 상품이므로 재구매할 수 있지만, 하나의 거래 ID로 두 번 지급되면 안 된다.

## 7. 가장 오래 걸린 문제: 결제는 됐는데 잔액은 0

실기기에서 Sandbox 구매 성공 메시지는 떴는데 잔액이 늘지 않았다. 이때 ‘구매 성공’은 Apple 결제 단계가 성공했다는 뜻이었고, 내 서버의 검증과 지급까지 성공했다는 뜻은 아니었다.

문제를 좁히는 과정에서 다음과 같은 코드를 보게 됐다.

```text
APPLE_LOOKUP_FAILED
APPLE_SIGNATURE_1_RUNTIME_UNSUPPORTED
APPLE_OCSP_VERIFICATION_FAILED
APPLE_OCSP_RESPONDER_CHAIN_FAILED_CA
APPLE_OCSP_RESPONDER_MISSING_FAILED_CA
APPLE_OCSP_RUNTIME_UNSUPPORTED_FAILED_CA
```

주의할 점은 이 이름들이 Apple의 공식 오류 코드가 아니라는 것이다. 다꾸시루 서버에서 실패 단계를 구분하기 위해 만든 진단 코드이고, 디버깅하면서 이름과 분류도 바뀌었다.

처음에는 키 설정을 확인했지만, 이후에는 실행 환경의 암호 연산 호환성도 문제라는 것을 알게 됐다. 다꾸시루에서 사용하려던 Node 기반 검증 경로를 Supabase Edge Runtime에서 그대로 실행할 수 없었다. 모든 Supabase 환경에서 같은 문제가 난다는 의미는 아니며, 이 프로젝트의 배포 환경에서 겪은 문제다.

최종 구현은 `jose`와 PKI.js를 사용하고, 일부 암호 연산에는 Noble 라이브러리 기반 호환 경로를 추가했다. OCSP는 인증서의 폐기 상태를 확인하는 단계다. 이 검사를 꺼서 통과시키는 대신 응답 서명자의 권한, 발급자 서명, 유효기간, OCSP 서명 용도, 응답 대상과 최신성을 확인하는 처리는 유지했다.

`crypto-engine.ts`에서는 우선 기존 암호 엔진으로 검증하고, 지원 불가 유형의 오류인 경우에만 제한된 호환 경로를 검토한다. 허용한 알고리즘·곡선·해시 조건을 통과한 뒤 실제 ECDSA 서명을 검증하는 부분은 다음과 같다.

```ts
      return curve.verify(signature.valueBlock.valueHexView, hash(bytes),
        publicKeyInfo.subjectPublicKey.valueBlock.valueHexView, { prehash: false, lowS: false, format: "der" });
```

이 부분에서 `prehash: false`는 바로 앞에서 이미 해시를 계산했기 때문에 다시 해시하지 않는다는 뜻이다. `format: "der"`는 인증서와 OCSP의 ECDSA 서명 형식에 맞춘 설정이다. 이 코드는 단독 사용 예제가 아니라, 알고리즘을 제한하는 앞부분과 함께 읽어야 한다.

OCSP의 키 식별자 계산에 사용하는 SHA-1도 런타임 독립적으로 처리했다. 이것은 결제 거래의 JWS 서명 알고리즘을 SHA-1로 낮췄다는 뜻이 아니다. 거래 JWS는 ES256으로 검증한다.

특히 이전 테스트의 빈틈을 보완하려고, 암호 검증 API가 ‘지원하지 않음’ 오류를 던지는 조건을 강제로 만들었다. 그 상태에서 정상 검증은 통과하고, 위조 서명과 만료 인증서는 거부되는지 확인했다. 같은 제한 조건으로 공개 Apple 인증서의 실제 OCSP 응답도 검증했다.

다만 이 호환 코드는 범용 결제 검증기의 완성본으로 소개하려는 것이 아니다. 보안 검증을 직접 조합하는 코드는 검토와 유지보수 비용이 크다. 새 프로젝트라면 먼저 배포 런타임에서 [Apple 공식 서버 라이브러리](https://github.com/apple/app-store-server-library-node)를 사용할 수 있는지 확인하는 것이 좋다.

이번에 배운 점은 ‘로컬에서 통과한 암호 검증’과 ‘배포 환경에서 정상 동작하는 암호 검증’은 별도로 확인해야 한다는 것이었다.

## 8. 결제가 아니라 미완료 처리를 다시 시도하도록 만들기

검증에 실패했다고 사용자에게 다시 결제하게 해서는 안 됐다. 이미 구매한 거래를 다시 확인할 수 있도록 ‘충전 확인 다시 시도’ 버튼을 만들었다.

`src/app/coin.tsx`에서는 미완료 거래를 읽고, 처음 결제했을 때와 같은 `completePurchase()`로 처리한다.

```ts
      const pending = await getPendingTransactionsIOS();
      let lastError: unknown;
      for (const purchase of pending) {
        try { await completePurchase(purchase); }
        catch (error) { lastError = error; }
      }
      if (lastError) throw lastError;
```

하나의 거래에서 실패해도 나머지 거래의 처리는 계속 시도한다. 지급은 이미 됐지만 거래 완료만 남았다면, 서버의 중복 지급 방지 덕분에 코인을 또 주지 않고 완료 처리를 이어갈 수 있다.

이 버튼은 완료된 모든 소모성 구매를 복원하는 기능이 아니다. 아직 완료 처리되지 않은 거래의 검증과 지급을 재시도하는 기능이다. 현재 구현에서는 스토어 연결과 서버 준비 상태가 갖춰졌을 때 결제 화면에서 자동 확인도 실행한다.

## 9. 어디까지 테스트했나

개발 단계에서 서버 연동까지 확인하기 위해 앱스토어 정식 출시가 반드시 필요한 것은 아니었다. Apple은 개발 서명 앱과 Sandbox 계정을 사용하는 테스트 경로를 제공한다. TestFlight 역시 별도의 최종 확인 경로로 남겨두었다. [Apple Sandbox 테스트 안내](https://developer.apple.com/help/app-store-connect/test-in-app-purchases/overview-of-testing-in-sandbox)

다꾸시루에서 실기기로 확인한 항목은 다음과 같다.

- 게스트 상태에서 Sandbox 결제를 진행할 수 있다.
- 결제 후 서버 검증을 거쳐 코인이 지급된다.
- ‘충전 확인 다시 시도’를 여러 번 눌러도 중복 지급되지 않는다.
- 앱을 재실행해도 잔액이 유지된다.

코드 테스트로는 잘못된 거래 정보, 위조·만료 인증서, OCSP 오류, 런타임 제한 조건 등을 확인했다. 코드 테스트와 실제 결제 테스트는 역할이 다르므로 둘 다 필요했다.

아직 남은 작업도 있다. TestFlight와 운영 환경 설정 확인, 지급 이후 발생한 환불·취소의 자동 반영이다. 현재는 검증 시점에 이미 취소·환불된 거래를 거절하지만, 지급 이후의 변경을 자동 반영하는 App Store Server Notifications V2와 환불 원장 처리는 별도 구현이 필요하다. Android 결제도 이번 범위에 포함하지 않았다.

Sandbox와 Production의 거래 키를 구분했다고 테스트 잔액과 운영 잔액까지 분리되는 것은 아니다. 테스트 지갑이 운영에 섞이지 않도록 환경과 데이터도 분리해 관리해야 한다.

## 마무리

애플 인앱결제를 붙이면서 가장 크게 바뀐 생각은 ‘결제 성공’의 기준이었다.

처음에는 결제창에서 성공 메시지가 뜨면 끝이라고 생각했다. 지금은 검증된 거래를 올바른 사용자에게 연결하고, 서버에 지급 기록과 잔액을 저장하고, 실패해도 재시도할 수 있으며, 같은 거래로 두 번 지급하지 않는 것까지가 하나의 결제 흐름이라고 생각한다.

다꾸시루에서는 그 흐름을 Sandbox에서 확인했다. 화면에 결제 버튼을 붙이는 것보다, 결제 이후 사용자가 받아야 할 코인을 끝까지 전달하는 부분에 더 많은 시간이 들었다.

---

### 초고의 실제 코드 출처

아래 링크는 로컬 코드 확인용이다. 블로그 게시 시에는 저장소 공개 범위에 맞는 링크로 교체하거나 이 목록을 제외한다.

- [결제 화면과 미완료 거래 처리](/Users/sominlee/Desktop/dev/dakkusiru/dakkusiru/src/app/coin.tsx)
- [서버 검증 요청](/Users/sominlee/Desktop/dev/dakkusiru/dakkusiru/src/services/iap/billing.ts)
- [익명 세션 생성과 계정 이전](/Users/sominlee/Desktop/dev/dakkusiru/dakkusiru/src/services/packAcquisitionService.ts)
- [서버 검증 진입점](/Users/sominlee/Desktop/dev/dakkusiru/dakkusiru/supabase/functions/verify-coin-purchase/index.ts)
- [Apple API 인증과 거래 조회](/Users/sominlee/Desktop/dev/dakkusiru/dakkusiru/supabase/functions/verify-coin-purchase/apple-api.ts)
- [거래 내용 검증](/Users/sominlee/Desktop/dev/dakkusiru/dakkusiru/supabase/functions/verify-coin-purchase/validation.ts)
- [인증서와 OCSP 검증](/Users/sominlee/Desktop/dev/dakkusiru/dakkusiru/supabase/functions/verify-coin-purchase/apple-verifier.ts)
- [암호 연산 호환 경로](/Users/sominlee/Desktop/dev/dakkusiru/dakkusiru/supabase/functions/verify-coin-purchase/crypto-engine.ts)
- [중복 지급 방지와 지갑 갱신 SQL](/Users/sominlee/Desktop/dev/dakkusiru/dakkusiru/supabase/migrations/202610150003_verified_apple_coins.sql)
