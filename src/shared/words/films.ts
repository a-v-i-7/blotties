import type { FilmPack } from '../types.ts';

// Indian film titles for drawing and charades. Titles only, picked by hand from Wikidata (CC0) for being well known and fine for all ages.
const RAW = {
  Hindi: `
3 Idiots, Taare Zameen Par, PK, Kabhi Khushi Kabhie Gham, Kuch Kuch Hota Hai, Devdas, Sholay, Dilwale Dulhania Le Jayenge, Lagaan, My Name Is Khan,
Chennai Express, Dangal, Om Shanti Om, Kal Ho Naa Ho, Mother India, Rang De Basanti, Veer-Zaara, Koi Mil Gaya, Dil Se, Chak De India,
Padmaavat, Dhoom, Awaara, Jodhaa Akbar, Krrish, Mughal-e-Azam, Barfi, Dabangg, Black, Don,
Bajirao Mastani, Ek Tha Tiger, Happy New Year, Disco Dancer, Swades, The Lunchbox, Mohabbatein, Baazigar, Bajrangi Bhaijaan, Dilwale,
Dil To Pagal Hai, Lage Raho Munna Bhai, English Vinglish, Rab Ne Bana Di Jodi, Main Hoon Na, Jab Tak Hai Jaan, Ghajini, Paheli, Zindagi Na Milegi Dobara, Neerja,
Dil Chahta Hai, Deewana, Queen, Pathaan, Student of the Year, Hum Aapke Hain Koun, Seeta Aur Geeta, Hero, Yeh Jawaani Hai Deewani, Bobby,
Shree 420, Jab We Met, Mr India, Tiger Zinda Hai, Sultan, Raja Hindustani, Munna Bhai MBBS, Amar Akbar Anthony, Karan Arjun, Hum Tum,
Anand, Guru, Pardes, Secret Superstar, Prem Ratan Dhan Payo, Mary Kom, Jawan, Kahaani, Deewaar, Agneepath,
Gully Boy, Pyaasa, Taal, Alibaba Aur 40 Chor, Duplicate, Vivah, Bhaag Milkha Bhaag, Dear Zindagi, Airlift, Andhadhun,
Tanhaji, Chori Chori Chupke Chupke, Aradhana, Chalte Chalte, Chamatkar, Pad Man, 12th Fail, Bunty Aur Babli, Lakshya, Kaho Naa Pyaar Hai,
Coolie, Kick, Hindi Medium, Zero, Bang Bang, Highway, Drishyam, Andaz Apna Apna, No Entry, Bhool Bhulaiyaa,
Rangeela, Mera Naam Joker, Hum Saath-Saath Hain, Maine Pyar Kiya, Zanjeer, Housefull, Guide, Baadshah, Jo Jeeta Wohi Sikandar, Dhamaal,
Phir Bhi Dil Hai Hindustani, Sarfarosh, Boot Polish, Hichki, Laapataa Ladies, Singh Is Kinng, Race, Roadside Romeo, Bhoothnath, Judwaa,
Baghban, Yes Boss, 2 States, Tubelight, Chhichhore, Players, Singham, Border, Band Baaja Baaraat, Garam Masala`,
  Tamil: `
Enthiran, Roja, Sivaji, Chandramukhi, Indian, Ponniyin Selvan, Vikram, Master, Nayagan, Jailer,
Leo, Jeans, Kochadaiyaan, Mersal, Anniyan, Thuppakki, Singam, Puli, Soorarai Pottru, Alaipayuthey,
Anjali, 36 Vayadhinile, Vikram Vedha, Bigil, Kaithi, Pizza, Nanban, Ghilli, Mudhalvan, Baashha,
Kaththi, Super Deluxe, Gentleman, Muthu, Thalapathi, Padayappa, 16 Vayathinile, Rickshawkaran, Ayalaan, Raja Rani`,
  Telugu: `
Baahubali, RRR, Magadheera, Eega, Pushpa, Mayabazar, Pokiri, Geetha Govindam, Hanu Man, Mahanati,
Gabbar Singh, Bommarillu, Manam, Chhatrapati, Srimanthudu, Race Gurram, Sita Ramam, Okkadu, Yamadonga, Rangasthalam,
Orange, Jersey, Taxiwala, Hi Nanna, Businessman`,
  Malayalam: `
Manichitrathazhu, Ustad Hotel, Bengaluru Days, Minnal Murali, Manjummel Boys, Premalu, Lucifer, Chemmeen, Premam, Pulimurugan,
My Dear Kuttichathan, Charlie, Maheshinte Prathikaaram, Marakkar, Jallikkattu, Akkare Akkare Akkare, Amaram, Mathilukal, Vanaprastham, Kumbalangi Nights,
Oru Vadakkan Veeragatha, Kaalapani, Nirmalyam, Aavesham, Allauddinum Albhutha Vilakkum, His Highness Abdullah, Ennu Ninte Moideen, Abhimanyu, Kodiyettam, Bharatham,
Athbhutha Dweepu, Indian Rupee, Pazhassi Raja, Rani Padmini, Hridayam, The Great Indian Kitchen, Varane Avashyamund, King of Kotha, Urumi, Bro Daddy,
Swayamvaram, Elippathayam`,
  Kannada: `
KGF, Kantara, 777 Charlie, Mungaru Male, Kirik Party, Raajakumara, RangiTaranga, Appu, Anna Bond, Anjani Putra,
Chakravyuha, Nagamandala, Milana, Mass Leader, Pailwan, Hudugaru, Paramathma, School Master, Power, Pallavi Anu Pallavi,
Jogayya, Lifeu Ishtene, Jackie, Pancharangi, First Rank Raju, Lucia, Vikrant Rona, Upendra, Aakash, Ananda Bhairavi,
Bettada Hoovu, Gulabi Talkies, Sangolli Rayanna, Thithi, Hebbuli, Avane Srimannarayana, Tagaru, Chamak, Bhajarangi, Yajamana,
Bangaarada Manushya, Habba, Jogi, Love Mocktail, Victory, Kittur Chennamma`,
  'Bengali and Marathi': `
Pather Panchali, Charulata, Goopy Gyne Bagha Byne, Sonar Kella, Hirak Rajar Deshe, Kabuliwala, Sairat, Timepass, Ventilator, Shyamchi Aai,
Apur Sansar, Aparajito, Jalsaghar, Mahanagar, Devi, Abhijan, Nayak, Chiriyakhana, Teen Kanya, Seemabaddha,
Meghe Dhaka Tara, Mahapurush, Kanchanjangha, Joi Baba Felunath, Subarnarekha, Parash Pathar, Antony Firingee, Khadaan, Harishchandrachi Factory, Shwaas,
Deool, Bucket List, Lai Bhaari, Ved, Baipan Bhari Deva, Mauli, Pinjra, Vitti Dandu, Naal, Balak-Palak,
Hirkani, Pawankhind, Bangarwadi, Balgandharva, AB Aani CD, Fatteshikast, Baboo Band Baaja, Tukaram`,
};

const split = (s: string) => s.split(/[,\n]/).map((w) => w.trim()).filter(Boolean);
export const FILMS_BY_LANGUAGE = Object.fromEntries(Object.entries(RAW).map(([k, v]) => [k, split(v)])) as Record<Exclude<FilmPack, '' | 'all'>, string[]>;
const all = Object.values(FILMS_BY_LANGUAGE).flat();
export const filmsIn = (pack: FilmPack): string[] => (pack === '' || pack === 'all' ? all : FILMS_BY_LANGUAGE[pack]);
