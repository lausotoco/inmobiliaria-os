// Protecciones del navegador para todo el sitio
const protecciones = [
  // Nadie puede meter el sitio dentro de otra página
  { key: "X-Frame-Options", value: "SAMEORIGIN" },
  {
    key: "Content-Security-Policy",
    // facebook: el píxel manda por formulario lo que no le cabe en la dirección
    value: "frame-ancestors 'self'; base-uri 'self'; object-src 'none'; form-action 'self' https://www.facebook.com https://checkout.wompi.co",
  },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=(), usb=()" },
  { key: "X-Content-Type-Options", value: "nosniff" },
];
// Páginas que se abren con un enlace privado: no salen en buscadores ni le cuentan su dirección a nadie
const enlacePrivado = [
  { key: "Referrer-Policy", value: "no-referrer" },
  { key: "X-Robots-Tag", value: "noindex, nofollow, noarchive" },
];

/** @type {import('next').NextConfig} */
const nextConfig = {
  poweredByHeader: false,
  async headers() {
    return [
      { source: "/:path*", headers: protecciones },
      { source: "/p/:token*", headers: enlacePrivado },
      { source: "/acuerdo/:token*", headers: enlacePrivado },
      { source: "/broker/videos/:id*", headers: enlacePrivado },
      { source: "/api/:ruta*", headers: enlacePrivado },
    ];
  },
  async redirects() {
    return [
      // Una sola política de datos. La ruta vieja sigue funcionando
      // para quien tenga el enlace guardado, pero apunta a la nueva.
      {
        source: "/legal/tratamiento-de-datos",
        destination: "/politica-de-datos",
        permanent: true,
      },
    ];
  },
};

export default nextConfig;
