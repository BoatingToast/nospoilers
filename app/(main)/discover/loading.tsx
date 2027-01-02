import { MovieCardSkeleton, Skeleton } from '@/components/ui/Skeleton'

export default function DiscoverLoading() {
  return (
    <div role="status" aria-label="Loading movies" className="bg-[#090909] pb-16">
      <div className="mx-auto grid w-[89%] max-w-[1500px] items-center gap-8 py-12 md:grid-cols-[45%_1fr]">
        <div className="space-y-6">
          <Skeleton className="h-4 w-36" />
          <Skeleton className="h-20 w-full max-w-lg" />
          <Skeleton className="h-4 w-48" />
          <Skeleton className="h-12 w-40 rounded-full" />
        </div>
        <Skeleton className="row-start-1 mx-auto aspect-[2/3] w-[43%] rounded-lg md:col-start-2 md:row-auto" />
      </div>
      <div className="mx-auto w-[89%] max-w-[1500px]">
        <Skeleton className="mt-12 h-9 w-56" />
        <div className="mt-5 flex gap-5 overflow-hidden">
          {Array.from({ length: 7 }).map((_, index) => <MovieCardSkeleton key={index} />)}
        </div>
      </div>
    </div>
  )
}
