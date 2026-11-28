/** @type {import('next').NextConfig} */
const nextConfig = {
  serverExternalPackages: ['pg', 'xlsx'],
  outputFileTracingIncludes: { '/api/**/*': ['./data/original.json'] },
  eslint: { ignoreDuringBuilds: true },
};
export default nextConfig;
