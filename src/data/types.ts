export interface BlackCard {
  id: string;
  text: string;
  pick: 1 | 2 | 3;
}

export interface WhiteCard {
  id: string;
  text: string;
}

export interface CardPack {
  id: string;
  name: string;
  official?: boolean;
  custom?: boolean;
  black: BlackCard[];
  white: WhiteCard[];
}
