import type { Metadata } from 'next';
import { PipelineApp } from '@/components/pipeline-app';

export const metadata: Metadata = {
  title: 'GSAP Animation Pipeline - Elementor + GTM',
  description:
    'AI-powered GSAP animation generator for Elementor-built WordPress sites, deployed via Google Tag Manager. Powered by NVIDIA Nemotron Ultra 550B with a zero-shot generation pipeline.',
  openGraph: {
    title: 'GSAP Animation Pipeline',
    description: 'AI-powered GSAP animation generator for Elementor + GTM',
  },
};

export default function Page() {
  return <PipelineApp />;
}
