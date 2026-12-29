/** Places for Find the Spy. Ones everybody has been to or can picture. */
export const PLACES = `
School, Railway station, Wedding hall, Cricket ground, Hospital, Cinema, Beach, Airport, Zoo, Vegetable market,
Bus stop, Library, Restaurant, Tea stall, Sweet shop, Barber shop, Post office, Police station, Fire station, Bank,
Swimming pool, Park, Museum, Circus, Farm, Hill station, Boat, Train, Petrol pump, Shopping mall,
Hotel, Gym, Bakery, Village fair, Water park, Science lab, Kitchen, Camping site, Bookshop, Theatre,
Aeroplane, Lift, Office, Factory, Garage, Castle, Desert, Jungle, Space station, Submarine`.split(/[,\n]/).map((s) => s.trim()).filter(Boolean);
