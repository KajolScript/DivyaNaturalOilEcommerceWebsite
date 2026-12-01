/** Simple home-cooking recipe ideas. Editorial content only — no nutrition or health claims. */
export type Recipe = {
  slug: string;
  title: string;
  oil: string;
  productSlug: string;
  time: string;
  serves: string;
  intro: string;
  ingredients: string[];
  steps: string[];
};

export const RECIPES: Recipe[] = [
  {
    slug: "groundnut-oil-tadka-dal",
    title: "Everyday Tadka Dal",
    oil: "Groundnut oil",
    productSlug: "cold-pressed-groundnut-oil",
    time: "35 min",
    serves: "4",
    intro: "A comforting toor dal finished with a sizzling cumin–garlic tadka.",
    ingredients: [
      "1 cup toor dal, rinsed",
      "3 cups water",
      "½ tsp turmeric",
      "Salt to taste",
      "2 tbsp groundnut oil",
      "1 tsp cumin seeds",
      "4 cloves garlic, sliced",
      "2 dried red chillies",
      "1 pinch asafoetida",
      "Fresh coriander to finish",
    ],
    steps: [
      "Pressure-cook the dal with water, turmeric and salt for 3–4 whistles, then whisk until smooth.",
      "Heat the groundnut oil in a small pan. Add cumin and let it crackle.",
      "Add garlic and fry until golden, then the red chillies and asafoetida.",
      "Pour the tadka over the hot dal, stir, and finish with coriander.",
    ],
  },
  {
    slug: "mustard-oil-aloo-bhaja",
    title: "Crisp Aloo Bhaja",
    oil: "Mustard oil",
    productSlug: "kachi-ghani-mustard-oil",
    time: "25 min",
    serves: "3",
    intro: "Thin potato strips fried in mustard oil with nigella seeds — a classic Bengali side.",
    ingredients: ["3 potatoes, cut into thin batons", "3 tbsp mustard oil", "½ tsp nigella seeds (kalonji)", "½ tsp turmeric", "Salt to taste", "1 green chilli, slit"],
    steps: [
      "Soak the potato batons in water for 10 minutes, then drain and pat completely dry.",
      "Heat the mustard oil until it just begins to smoke, then lower the heat slightly.",
      "Add nigella seeds and green chilli, then the potatoes, turmeric and salt.",
      "Fry on medium heat, turning occasionally, until crisp and golden.",
    ],
  },
  {
    slug: "coconut-oil-vegetable-avial",
    title: "Vegetable Avial",
    oil: "Coconut oil",
    productSlug: "cold-pressed-coconut-oil",
    time: "40 min",
    serves: "4",
    intro: "Mixed vegetables in a coconut–curd sauce, finished with a drizzle of coconut oil and curry leaves.",
    ingredients: [
      "3 cups mixed vegetables (drumstick, carrot, beans, raw banana), cut into batons",
      "½ tsp turmeric",
      "Salt to taste",
      "¾ cup grated coconut",
      "2 green chillies",
      "1 tsp cumin seeds",
      "½ cup thick curd, whisked",
      "1 tbsp coconut oil",
      "1 sprig curry leaves",
    ],
    steps: [
      "Cook the vegetables with turmeric, salt and a splash of water until just tender.",
      "Grind coconut, green chillies and cumin to a coarse paste with a little water.",
      "Stir the paste into the vegetables and simmer for 3–4 minutes. Turn off the heat and fold in the curd.",
      "Drizzle with coconut oil, add curry leaves, cover for a minute and serve with rice.",
    ],
  },
];

export const getRecipe = (slug: string) => RECIPES.find((r) => r.slug === slug) ?? null;
