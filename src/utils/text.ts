// finds a text exactly as it is written, so letters like ( or . have no special meaning
const getSearchPattern = (searchText: string, caseSensitive: boolean): RegExp => new RegExp(searchText.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), caseSensitive ? 'g' : 'gi');

export {getSearchPattern};
