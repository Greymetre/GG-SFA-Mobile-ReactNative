export interface SearchableProduct {
    label: string;          // product name
    ggNo?: string;          // product_no
    oeNo?: string;          // part_no ("OE Part No" in the admin panel)
    modelNo?: string;
    specification?: string;
    description?: string;
}

const lower = (value?: string) => String(value || '').toLowerCase();

// "GG-12 34/A" and "gg1234a" should match each other
const compact = (value?: string) => lower(value).replace(/[\s\-_./\\]+/g, '');

/**
 * Finds products by name, GG No, OE / part number, model no, specification or description.
 * Every typed word has to match, in any field and any order. Products whose name or
 * number starts with the typed text come first.
 */
export const searchProducts = <T extends SearchableProduct>(products: T[], query: string): T[] => {
    const words = lower(query).split(/\s+/).filter(Boolean);
    const compactQuery = compact(query);
    if (!words.length || !compactQuery) return [];

    const ranked: { product: T; rank: number }[] = [];

    products.forEach((product) => {
        const codes = [product.ggNo, product.oeNo, product.modelNo].map(compact);
        const text = [
            product.label, product.ggNo, product.oeNo, product.modelNo,
            product.specification, product.description,
        ].map(lower).join('\n');

        const codeMatch = codes.some((code) => code.includes(compactQuery));
        if (!codeMatch && !words.every((word) => text.includes(word))) return;

        let rank = 3;
        if (codes.some((code) => code === compactQuery)) rank = 0;
        else if (codes.some((code) => code.startsWith(compactQuery))) rank = 1;
        else if (codeMatch || lower(product.label).startsWith(words.join(' '))) rank = 2;

        ranked.push({ product, rank });
    });

    // sort is stable, so products with the same rank keep the API order
    return ranked.sort((a, b) => a.rank - b.rank).map((entry) => entry.product);
};
