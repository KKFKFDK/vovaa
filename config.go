package main

import "strconv"

type Config struct {
	DBUser     string
	DBPassword string
	DBName     string
	SSLMode    string
	Host       string
	Port       int
}

func GetConfig() *Config {
	return &Config{
		DBUser:     "postgres",
		DBPassword: "112233",
		DBName:     "go_course",
		SSLMode:    "disable",
		Host:       "localhost",
		Port:       5432,
	}
}

func (c *Config) GetDBConnString() string {
	return "user=" + c.DBUser +
		" password=" + c.DBPassword +
		" dbname=" + c.DBName +
		" sslmode=" + c.SSLMode +
		" host=" + c.Host +
		" port=" + strconv.Itoa(c.Port)
}
