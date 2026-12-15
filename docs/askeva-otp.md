# Askeva WhatsApp OTP

The backend supports WHATSAPP_OTP_PROVIDER=askeva and the existing gateway provider. Use server-only variables:

```dotenv
WHATSAPP_OTP_PROVIDER=askeva
ASKEVA_API_ENDPOINT=https://backend.askeva.io/v1/message/send-message
ASKEVA_TOKEN=your-private-token
ASKEVA_TEMPLATE_NAME=otpenglish
ASKEVA_TEMPLATE_LANGUAGE=en
```

The template name was supplied as otpenglish, category AUTHENTICATION. The language defaults in the example to en; confirm its exact approved language code (for example en or en_US) in the Askeva dashboard. This implementation assumes an OTP body parameter and the standard authentication copy-code/URL button at index 0. Confirm against the approved template before live rollout.

The request contract follows the [published third-party Askeva client](https://github.com/jrwebdeveloper1/askeva-whatsapp/blob/main/src/AskEvaClient.php): POST to the endpoint with token in the query string, a to number containing country code without plus, type=template, name/language, and identical OTP text in body and button parameters. This is not account-specific verification; the official public docs did not expose a complete usable contract during implementation. No actual provider call or live message was made.

The backend accepts a provider message ID from messages[0].id, data.messages[0].id, message_id or messageId (at root or inside data). An HTTP 200 without a recognized acceptance ID is rejected, as are explicit error/success=false/status=false/failure responses. If your account uses a different response envelope, provide a sanitized example with tokens, phone numbers and OTP removed so the parser can be matched accurately. SENT means accepted by the provider, not confirmed WhatsApp delivery; delivery-receipt webhook integration is separate.

Call POST /api/auth/otp/request with the E.164 phone number. A verified active storefront hostname and deployed ecommerce tables are required. Delivery failure invalidates the challenge. Verification and sessions remain handled by the existing OTP/session service; Askeva only sends the message. The app stores a keyed OTP digest, not the plaintext code, and never returns the code to the browser.

Do not use REACT_APP_ASKEVA_TOKEN or include the provider token in browser JavaScript. Keep it in the ignored backend .env or deployment secret storage. Redact outbound URLs/query strings in proxy/APM logs because this provider contract uses a query credential. Rotate the supplied token if it has already been shipped in a frontend build or otherwise exposed. The provider endpoint must use HTTPS; redirects are disabled, requests time out after ten seconds, and provider error text is never logged or returned.

Local configuration is not proof of template approval, token validity, successful delivery, or database availability. Live sending requires a deliberate recipient/test and is not part of these mocked tests.
