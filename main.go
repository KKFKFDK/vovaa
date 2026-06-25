package main

import (
	"database/sql"
	"encoding/json"
	"html/template"
	"log"
	"net/http"
	"strconv"
	"time"

	_ "github.com/lib/pq"
)

var tmpl = template.Must(template.ParseFiles("templates/index.html"))
var editTmpl = template.Must(template.ParseFiles("templates/edit.html"))

type City struct {
	ID        int     `json:"id"`
	Name      string  `json:"name"`
	Lat       float64 `json:"lat"`
	Lon       float64 `json:"lon"`
	Color     string  `json:"color"`
	URL       string  `json:"url"`
	FlagColor string  `json:"flagColor"`
}

type CitiesResponse struct {
	Cities []City `json:"cities"`
}

var db *sql.DB

type TableColumns struct {
	HasLat       bool
	HasLon       bool
	HasColor     bool
	HasFlagColor bool
	HasURL       bool
}

func initDB() {
	var err error
	config := GetConfig()
	connStr := config.GetDBConnString()

	db, err = sql.Open("postgres", connStr)
	if err != nil {
		log.Fatal("ошибка подключения к БД:", err)
	}
	err = db.Ping()
	if err != nil {
		log.Fatal("ошибка проверки подключения к БД:", err)
	}

	log.Println("подключение к PostgreSQL успешно установлено")
	ensureTableColumns()
	ensureDataExists()
}

func ensureTableColumns() {
	columns := getTableColumns()

	log.Printf("существующие столбцы: id, name")
	if columns.HasLat {
		log.Printf("  - lat")
	}
	if columns.HasLon {
		log.Printf("  - lon")
	}
	if columns.HasColor {
		log.Printf("  - color")
	}
	if columns.HasFlagColor {
		log.Printf("  - flag_color")
	}
	if columns.HasURL {
		log.Printf("  - url")
	}

	if !columns.HasLat {
		log.Println("добавляем столбец lat...")
		_, err := db.Exec("ALTER TABLE cities ADD COLUMN lat DECIMAL(10, 6)")
		if err != nil {
			log.Printf("ошибка добавления столбца lat: %v", err)
		}
	}

	if !columns.HasLon {
		log.Println("добавляем столбец lon...")
		_, err := db.Exec("ALTER TABLE cities ADD COLUMN lon DECIMAL(10, 6)")
		if err != nil {
			log.Printf("ошибка добавления столбца lon: %v", err)
		}
	}

	if !columns.HasColor {
		log.Println("добавляем столбец color...")
		_, err := db.Exec("ALTER TABLE cities ADD COLUMN color VARCHAR(7) DEFAULT '#ff3333'")
		if err != nil {
			log.Printf("ошибка добавления столбца color: %v", err)
		}
	}

	if !columns.HasFlagColor {
		log.Println("добавляем столбец flag_color...")
		_, err := db.Exec("ALTER TABLE cities ADD COLUMN flag_color VARCHAR(7) DEFAULT '#ff8888'")
		if err != nil {
			log.Printf("ошибка добавления столбца flag_color: %v", err)
		}
	}

	if !columns.HasURL {
		log.Println("добавляем столбец url...")
		_, err := db.Exec("ALTER TABLE cities ADD COLUMN url TEXT")
		if err != nil {
			log.Printf("ошибка добавления столбца url: %v", err)
		}
	}
}

func getTableColumns() TableColumns {
	var cols TableColumns

	rows, err := db.Query(`
		SELECT column_name 
		FROM information_schema.columns 
		WHERE table_name = 'cities'
	`)
	if err != nil {
		log.Printf("ошибка получения структуры таблицы: %v", err)
		return cols
	}
	defer rows.Close()

	for rows.Next() {
		var colName string
		rows.Scan(&colName)

		switch colName {
		case "lat":
			cols.HasLat = true
		case "lon":
			cols.HasLon = true
		case "color":
			cols.HasColor = true
		case "flag_color":
			cols.HasFlagColor = true
		case "url":
			cols.HasURL = true
		}
	}

	return cols
}

func ensureDataExists() {
	var count int
	err := db.QueryRow("SELECT COUNT(*) FROM cities").Scan(&count)
	if err != nil {
		log.Printf("Ошибка проверки данных: %v", err)
		return
	}

	if count > 0 {
		log.Printf("В таблице уже есть %d записей", count)
		updateNullValues()
		return
	}

	log.Println("Таблица пуста, вставляем начальные данные...")
	insertInitialData()
}

func updateNullValues() {
	var hasNull bool
	err := db.QueryRow("SELECT EXISTS(SELECT 1 FROM cities WHERE lat IS NULL OR lon IS NULL)").Scan(&hasNull)
	if err != nil {
		log.Printf("ошибка проверки NULL значений: %v", err)
		return
	}

	if hasNull {
		log.Println("найдены NULL значения в lat или lon")
		result, err := db.Exec("DELETE FROM cities WHERE lat IS NULL OR lon IS NULL")
		if err != nil {
			log.Printf("ошибка удаления записей с NULL: %v", err)
		} else {
			rowsAffected, _ := result.RowsAffected()
			log.Printf("удалено %d записей с NULL значениями", rowsAffected)
		}
		insertInitialData()
	}
}

func insertInitialData() {
	cities := []struct {
		name      string
		lat       float64
		lon       float64
		color     string
		url       string
		flagColor string
	}{
		{"Анадырь", 64.8492, -178.1011, "#ff3333", "http://www.piton.ru:99/webcam/snapsmall.jpg", "#ff8888"},
		{"Санкт-Петербург", 60.2574, -30.3921, "#33ff33", "https://rutube.ru/video/86e2f45785378c866d212e7f5f5447b0/?r=plemwd", "#88ff88"},
		{"Стамбул", 41.0644, -29.0398, "#ff69b4", "http://w.enka.com/camhd/cam1/c.jpg?1780850046193", "#ff69b4"},
		{"Нью-Йорк", 40.6997, 74.4288, "#1e90ff", "https://www.youtube.com/watch?v=4GlkYIt07ro", "#1e90ff"},
		{"Сан-Франциско", 33.9626, 118.2798, "#ffffff", "https://www.youtube.com/watch?v=EO_1LWqsCNE", "#ffffff"},
		{"Красноярск", 56.0184, -92.8672, "#ff6600", "https://krkvideo2.orionnet.online/cam2183/preview.jpg", "#ff6600"},
		{"Новосибирск", 55.030204, -82.920430, "#00cc99", "https://www.earthtv.com/ru/камера/новосибирск-центр-города?utm_source=chatgpt.com", "#00cc99"},
		{"Намибия", -20.080573, -17.192733, "#cc66ff", "https://www.youtube.com/watch?v=n0y1ZOwrDQI", "#cc66ff"},
		{"Аргентина [Ушуая]", -54.8054, 68.3002, "#3399ff", "https://www.skylinewebcams.com/en/webcam/argentina/tierra-del-fuego/ushuaia/ushuaia.html", "#3399ff"},
		{"Сумы", 50.911980, -34.802764, "#ffcc00", "", "#ffcc00"},
		{"Владикавказ", 43.024616, -44.681771, "#b0ff00", "https://youwebcams.org/vladikavkaz/zhk-mikrorajon-novyj-gorod/", "#b0ff00"},
		{"Владивосток", 43.115542, -131.885494, "#b0ff00", "https://www.youtube.com/watch?v=st0kpnZdQD4", "#b0ff00"},
		{"Синегал", 14.838478, 17.231978, "#ff0000", "https://www.skylinewebcams.com/en/webcam/senegal/dakar/niaga-peulh/lac-rose.html", "#ff0000"},
		{"Челябинск", 55.159902, -61.402554, "#ff0000", "https://www.youtube.com/watch?v=eNW5WRoYJ5Y", "#ff0000"},
		{"Минск", 53.908320, -27.556567, "#ff0000", "https://www.youtube.com/watch?v=qnUsHe_xslY", "#ff0000"},
		{"Тайланд", 9.559, -100.028, "#ff0000", "https://www.youtube.com/watch?v=CSp55hSd_6A", "#ff0000"},
		{"Гавайи", 20.7739, 156.4570, "#b0ff00", "https://www.youtube.com/watch?v=iWCeBAxRCBo", "#b0ff00"},
		{"Йеллоустон", 44.5989, 110.4999, "#b0ff00", "https://www.youtube.com/watch?v=dN1uDn-Luno", "#b0ff00"},
		{"Шотландия", 44.4928, 63.9175, "#b0ff00", "https://www.novascotiawebcams.com/webcams/peggys-cove-lighthouse", "#b0ff00"},
		{"Чили", -12.33028, 76.83149, "#ff6600", "https://www.skylinewebcams.com/ru/webcam/peru/lima/lima/playa-senoritas-punta-hermosa.html", "#ff6600"},
		{"Австралия", -33.852320, -151.210807, "#ff6600", "https://www.youtube.com/watch?v=5uZa3-RMFos", "#ff6600"},
		{"Ленск", 60.712983, -114.919850, "#ff69b4", "https://www.youtube.com/watch?v=4Uaxi5akPZA", "#ff69b4"},
		{"Вьетнам", 12.2797, -109.2019, "#00ccff", "https://www.youtube.com/watch?v=SCpZOgLKVfY", "#00ccff"},
	}

	_, err := db.Exec("DELETE FROM cities")
	if err != nil {
		log.Printf("Ошибка очистки таблицы: %v", err)
		return
	}
	stmt, err := db.Prepare(`
		INSERT INTO cities (name, lat, lon, color, url, flag_color) 
		VALUES ($1, $2, $3, $4, $5, $6)
	`)
	if err != nil {
		log.Printf("ошибка подготовки запроса: %v", err)
		return
	}
	defer stmt.Close()

	inserted := 0
	for _, city := range cities {
		_, err = stmt.Exec(city.name, city.lat, city.lon, city.color, city.url, city.flagColor)
		if err != nil {
			log.Printf("ошибка вставки города %s: %v", city.name, err)
		} else {
			inserted++
		}
	}

	log.Printf("вставлено %d городов из %d", inserted, len(cities))
}

func indexHandler(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-cache, no-store, must-revalidate")
	w.Header().Set("Pragma", "no-cache")
	w.Header().Set("Expires", "0")

	err := tmpl.Execute(w, nil)
	if err != nil {
		http.Error(w, err.Error(), http.StatusInternalServerError)
	}
}

func editHandler(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-cache, no-store, must-revalidate")
	w.Header().Set("Pragma", "no-cache")
	w.Header().Set("Expires", "0")

	err := editTmpl.Execute(w, nil)
	if err != nil {
		http.Error(w, err.Error(), http.StatusInternalServerError)
	}
}

func citiesHandler(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Content-Type", "application/json")
	w.Header().Set("Cache-Control", "no-cache, no-store, must-revalidate")
	w.Header().Set("Pragma", "no-cache")
	w.Header().Set("Expires", "0")
	w.Header().Set("Access-Control-Allow-Origin", "*")

	columns := getTableColumns()
	query := "SELECT id, name"

	if columns.HasLat {
		query += ", COALESCE(lat, 0) as lat"
	} else {
		query += ", 0 as lat"
	}

	if columns.HasLon {
		query += ", COALESCE(lon, 0) as lon"
	} else {
		query += ", 0 as lon"
	}

	if columns.HasColor {
		query += ", COALESCE(color, '#ff3333') as color"
	} else {
		query += ", '#ff3333' as color"
	}

	if columns.HasURL {
		query += ", COALESCE(url, '') as url"
	} else {
		query += ", '' as url"
	}

	if columns.HasFlagColor {
		query += ", COALESCE(flag_color, '#ff8888') as flag_color"
	} else {
		query += ", '#ff8888' as flag_color"
	}

	query += " FROM cities ORDER BY id"

	log.Printf("выполняем запрос: %s", query)
	rows, err := db.Query(query)
	if err != nil {
		http.Error(w, "ошибка получения данных из БД: "+err.Error(), http.StatusInternalServerError)
		log.Println("ошибка запроса к БД:", err)
		return
	}
	defer rows.Close()

	var cities []City

	for rows.Next() {
		var city City
		err := rows.Scan(
			&city.ID,
			&city.Name,
			&city.Lat,
			&city.Lon,
			&city.Color,
			&city.URL,
			&city.FlagColor,
		)
		if err != nil {
			log.Println("ошибка сканирования строки:", err)
			continue
		}
		cities = append(cities, city)
	}

	if err = rows.Err(); err != nil {
		http.Error(w, "ошибка чтения данных: "+err.Error(), http.StatusInternalServerError)
		return
	}

	response := CitiesResponse{
		Cities: cities,
	}

	log.Printf("отправлено %d городов из БД", len(cities))
	json.NewEncoder(w).Encode(response)
}

func timeHandler(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Content-Type", "application/json")
	w.Header().Set("Cache-Control", "no-cache, no-store, must-revalidate")
	w.Header().Set("Pragma", "no-cache")
	w.Header().Set("Expires", "0")

	timezones := []string{
		"UTC",
		"Europe/Moscow",
		"Europe/Berlin",
		"Europe/London",
		"America/New_York",
		"Asia/Tokyo",
	}

	response := map[string]interface{}{
		"utc":       time.Now().UTC().Format(time.RFC3339),
		"timezones": timezones,
	}

	json.NewEncoder(w).Encode(response)
}

func deleteCityHandler(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodDelete {
		http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
		return
	}

	idStr := r.URL.Query().Get("id")
	if idStr == "" {
		http.Error(w, "ID not provided", http.StatusBadRequest)
		return
	}

	id, err := strconv.Atoi(idStr)
	if err != nil {
		http.Error(w, "invalid ID", http.StatusBadRequest)
		return
	}

	result, err := db.Exec("DELETE FROM cities WHERE id = $1", id)
	if err != nil {
		http.Error(w, "error deleting city: "+err.Error(), http.StatusInternalServerError)
		return
	}

	rowsAffected, _ := result.RowsAffected()
	if rowsAffected == 0 {
		http.Error(w, "city not found", http.StatusNotFound)
		return
	}

	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(map[string]interface{}{
		"success": true,
		"message": "City deleted successfully",
	})
}

func addCityHandler(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
		return
	}

	var city City
	err := json.NewDecoder(r.Body).Decode(&city)
	if err != nil {
		http.Error(w, "invalid request body", http.StatusBadRequest)
		return
	}

	if city.Name == "" {
		http.Error(w, "name is required", http.StatusBadRequest)
		return
	}

	var id int
	err = db.QueryRow(`
		INSERT INTO cities (name, lat, lon, color, url, flag_color)
		VALUES ($1, $2, $3, $4, $5, $6)
		RETURNING id
	`, city.Name, city.Lat, city.Lon, city.Color, city.URL, city.FlagColor).Scan(&id)

	if err != nil {
		http.Error(w, "Error adding city: "+err.Error(), http.StatusInternalServerError)
		return
	}

	city.ID = id
	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(map[string]interface{}{
		"success": true,
		"city":    city,
	})
}

func updateCityHandler(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPut {
		http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
		return
	}

	idStr := r.URL.Query().Get("id")
	if idStr == "" {
		http.Error(w, "ID not provided", http.StatusBadRequest)
		return
	}

	id, err := strconv.Atoi(idStr)
	if err != nil {
		http.Error(w, "invalid ID", http.StatusBadRequest)
		return
	}

	var city City
	err = json.NewDecoder(r.Body).Decode(&city)
	if err != nil {
		http.Error(w, "invalid request body", http.StatusBadRequest)
		return
	}

	result, err := db.Exec(`
		UPDATE cities 
		SET name = $1, lat = $2, lon = $3, color = $4, url = $5, flag_color = $6
		WHERE id = $7
	`, city.Name, city.Lat, city.Lon, city.Color, city.URL, city.FlagColor, id)

	if err != nil {
		http.Error(w, "error updating city: "+err.Error(), http.StatusInternalServerError)
		return
	}

	rowsAffected, _ := result.RowsAffected()
	if rowsAffected == 0 {
		http.Error(w, "city not found", http.StatusNotFound)
		return
	}

	city.ID = id
	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(map[string]interface{}{
		"success": true,
		"city":    city,
	})
}

func main() {
	initDB()
	defer db.Close()

	http.HandleFunc("/", indexHandler)
	http.HandleFunc("/edit", editHandler)
	http.HandleFunc("/api/cities", citiesHandler)
	http.HandleFunc("/api/time", timeHandler)
	http.HandleFunc("/api/delete-city", deleteCityHandler)
	http.HandleFunc("/api/add-city", addCityHandler)
	http.HandleFunc("/api/update-city", updateCityHandler)

	fs := http.FileServer(http.Dir("./static"))
	http.Handle("/static/", http.StripPrefix("/static/", http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Cache-Control", "no-cache, no-store, must-revalidate")
		w.Header().Set("Pragma", "no-cache")
		w.Header().Set("Expires", "0")
		fs.ServeHTTP(w, r)
	})))

	log.Println("сервер запущен на порту 5050")
	log.Fatal(http.ListenAndServe(":5050", nil))
}
