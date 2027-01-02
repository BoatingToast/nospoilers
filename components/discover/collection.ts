export interface GalleryFilm {
  id: number
  title: string
  posterPath: string | null
  backdrop: string | null
  genres: string[]
  year: string
  rating: string | null
}

export interface GalleryRoom {
  title: string
  films: GalleryFilm[]
}

// Curated from the app's TMDb catalog. Keep the exhibition open during catalog outages.
export const permanentCollection: GalleryRoom[] = [
  {
    title: 'Beyond reality',
    films: [
      {
        id: 157336, title: "Interstellar", year: '2014', rating: '8.4', genres: [],
        posterPath: '/gEU2QniE6E77NI6lCU6MxlNBvIx.jpg', backdrop: '/xJHokMbljvjADYdit5fK5VQsXEG.jpg',
      },
      {
        id: 693134, title: "Dune: Part Two", year: '2024', rating: '8.3', genres: [],
        posterPath: '/czembW0Rk1Ke7lCJGahbOhdCuhV.jpg', backdrop: '/xOMo8BRK7PfcJv9JCnx7s5hj0PX.jpg',
      },
      {
        id: 335984, title: "Blade Runner 2049", year: '2017', rating: '7.6', genres: [],
        posterPath: '/gajva2L0rPYkEWjzgFlBXCAVBE5.jpg', backdrop: '/ilRyazdMJwN05exqhwK4tMKBYZs.jpg',
      },
      {
        id: 603, title: "The Matrix", year: '1999', rating: '8.2', genres: [],
        posterPath: '/f89U3ADr1oiB1s9GkdPOEpXUk5H.jpg', backdrop: '/ncEsesgOJDNrTUED89hYbA117wo.jpg',
      },
      {
        id: 27205, title: "Inception", year: '2010', rating: '8.4', genres: [],
        posterPath: '/edv5CZvWj09upOsy2Y6IwDhK8bt.jpg', backdrop: '/8ZTVqvKDQ8emSGUEMjsS4yHAwrp.jpg',
      },
      {
        id: 348, title: "Alien", year: '1979', rating: '8.2', genres: [],
        posterPath: '/vfrQk5IPloGg1v9Rzbh2Eg3VGyM.jpg', backdrop: '/AmR3JG1VQVxU8TfAvljUhfSFUOx.jpg',
      },
      {
        id: 10681, title: "WALL·E", year: '2008', rating: '8.1', genres: [],
        posterPath: '/2Wjn5vxvJmomJQkLuUwyX2hBaif.jpg', backdrop: '/fK5ssgvtI43z19FoWigdlqgpLRE.jpg',
      },
      {
        id: 1124, title: "The Prestige", year: '2006', rating: '8.2', genres: [],
        posterPath: '/bdN3gXuIZYaJP7ftKK2sU0nPtEA.jpg', backdrop: '/mfJepkInUbiZ0mFXFhDNz8ko6Zr.jpg',
      },
      {
        id: 155, title: "The Dark Knight", year: '2008', rating: '8.5', genres: [],
        posterPath: '/qJ2tW6WMUDux911r6m7haRef0WH.jpg', backdrop: '/nMKdUUepR0i5zn0y1T4CsSB5chy.jpg',
      },
    ],
  },
  {
    title: 'Modern classics',
    films: [
      {
        id: 496243, title: "Parasite", year: '2019', rating: '8.5', genres: [],
        posterPath: '/7IiTTgloJzvGI1TAYymCfbfl3vT.jpg', backdrop: '/hiKmpZMGZsrkA3cdce8a7Dpos1j.jpg',
      },
      {
        id: 244786, title: "Whiplash", year: '2014', rating: '8.4', genres: [],
        posterPath: '/7fn624j5lj3xTme2SgiLCeuedmO.jpg', backdrop: '/vNXGrknx4GjWLgmuNTftWZluIUl.jpg',
      },
      {
        id: 313369, title: "La La Land", year: '2016', rating: '7.9', genres: [],
        posterPath: '/uDO8zWDhfWwoFdKS4fzkUJt0Rf0.jpg', backdrop: '/nofXR1TN1vgGjdfnwGQwFaAWBaY.jpg',
      },
      {
        id: 120467, title: "The Grand Budapest Hotel", year: '2014', rating: '8.1', genres: [],
        posterPath: '/eWdyYQreja6JGCzqHWXpWHDrrPo.jpg', backdrop: '/xHDynIimfsgj0ZOs0j5ma8v1vmM.jpg',
      },
      {
        id: 37165, title: "The Truman Show", year: '1998', rating: '8.1', genres: [],
        posterPath: '/vuza0WqY239yBXOadKlGwJsZJFE.jpg', backdrop: '/aCHn2TXYJfzPXQKA6r9mKPbMlUB.jpg',
      },
      {
        id: 13, title: "Forrest Gump", year: '1994', rating: '8.5', genres: [],
        posterPath: '/arw2vcBveWOVZr6pxd9XTd1TdQa.jpg', backdrop: '/3h1JZGDhZ8nzxdgvkxha0qBqi05.jpg',
      },
      {
        id: 129, title: "Spirited Away", year: '2002', rating: '8.5', genres: [],
        posterPath: '/39wmItIWsg5sZMyRUHLkWBcuVCM.jpg', backdrop: '/Ab8mkHmkYADjU7wQiOkia9BzGvS.jpg',
      },
      {
        id: 8587, title: "The Lion King", year: '1994', rating: '8.3', genres: [],
        posterPath: '/sKCr78MXSLixwmZ8DyJLrpMsd15.jpg', backdrop: '/wXsQvli6tWqja51pYxXNG1LFIGV.jpg',
      },
      {
        id: 354912, title: "Coco", year: '2017', rating: '8.2', genres: [],
        posterPath: '/gGEsBPAijhVUFoiNpgZXqRVWJt2.jpg', backdrop: '/askg3SMvhqEl4OL52YuvdtY40Yb.jpg',
      },
    ],
  },
]
