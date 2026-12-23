// Preloaded with `node --import`: replaces fetch so the parser runs against a fixed RSS feed.
const rss = `<?xml version="1.0"?><rss><channel>
<item><title><![CDATA[Backend Developer Node.js]]></title><link>https://www.tecnoempleo.com/oferta-1</link>
<description><![CDATA[<b>Empresa:</b>&nbsp;Acme SL<br><b>Población:</b>&nbsp;Madrid<br><b>Provincia:</b>&nbsp;Madrid<br>100% remoto]]></description>
<pubDate>Tue, 15 Dec 2026 09:00:00 +0100</pubDate></item>
<item><title><![CDATA[DevOps]]></title><link>https://www.tecnoempleo.com/oferta-2</link>
<description><![CDATA[<b>Empresa:</b>&nbsp;Beta<br><b>Población:</b>&nbsp;Híbrido<br><b>Provincia:</b>&nbsp;Barcelona<br>]]></description></item>
</channel></rss>`;
globalThis.fetch = async () => ({ ok: true, status: 200, text: async () => rss });
