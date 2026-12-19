import { Prisma } from '../../generated/prisma/client.js';

// Both order and delivery ownership must use the same WhatsApp comparison.
export const retailerWhatsappNumber = Prisma.sql`CROSS APPLY (SELECT
  REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(
    LTRIM(RTRIM(r.Whatsapp)), '+', ''), ' ', ''), '-', ''), '(', ''), ')', ''), '.', ''),
    CHAR(9), ''), CHAR(10), ''), CHAR(13), ''), NCHAR(160), '') AS phone) n`;

export function retailerWhatsappMatch(verifiedPhone: Prisma.Sql) {
  return Prisma.sql`(n.phone = REPLACE(${verifiedPhone}, '+', '')
    OR n.phone = '00' + REPLACE(${verifiedPhone}, '+', '')
    OR (LEN(${verifiedPhone}) = 13 AND LEFT(${verifiedPhone}, 3) = '+91'
      AND SUBSTRING(${verifiedPhone}, 4, 1) BETWEEN '6' AND '9'
      AND RIGHT(${verifiedPhone}, 10) NOT LIKE '%[^0-9]%'
      AND (n.phone = RIGHT(${verifiedPhone}, 10) OR n.phone = '0' + RIGHT(${verifiedPhone}, 10))))`;
}
