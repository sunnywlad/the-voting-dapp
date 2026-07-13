'use client'

import { use } from "react"
import VoteRoute from "@/components/VoteRoute"

type PageProps = {
  params: Promise<{ address: string }>
}

const Page = ({ params }: PageProps) => {
  const { address } = use(params)
  return <VoteRoute addressParam={address} />
}

export default Page
