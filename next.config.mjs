/** @type {import('next').NextConfig} */
const nextConfig = {
  async redirects() {
    return [
      {
        source: '/google087ba68355c1f36e.html', 
        destination: 'https://www.cyepro.com/google087ba68355c1f36e.html', 
        permanent: false, 
      },
    ]
  },
}

export default nextConfig
