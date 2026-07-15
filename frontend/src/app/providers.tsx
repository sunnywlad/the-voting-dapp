'use client'

import { WagmiProvider } from 'wagmi'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createAppKit } from '@reown/appkit/react'
import { wagmiAdapter, networks, projectId } from '@/config'
import { sepolia } from '@reown/appkit/networks'

const queryClient = new QueryClient()

createAppKit({
  adapters: [wagmiAdapter],
  networks,
  projectId,
  metadata: {
    name: 'Voting Projet3',
    description: 'dApp de Vote',
    url: 'https://the-voting-dapp.vercel.app',
    icons: ['https://the-voting-dapp.vercel.app/favicon.ico'],
  },
  defaultNetwork: sepolia,
  themeMode: 'light',
  themeVariables: {
    '--w3m-accent': '#2f7fe0',
    '--w3m-color-mix': '#ffffff',
    '--w3m-color-mix-strength': 40,
    '--w3m-font-family': 'var(--font-libre), Georgia, serif',
  },
})

export default function Providers({ children }: { children: React.ReactNode }) {
  return (
    <WagmiProvider config={wagmiAdapter.wagmiConfig}>
      <QueryClientProvider client={queryClient}>
        {children}
      </QueryClientProvider>
    </WagmiProvider>
  )
}
