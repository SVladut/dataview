package com.example.backendSportData;

import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;
import org.springframework.scheduling.annotation.EnableScheduling;

@SpringBootApplication
@EnableScheduling
public class BackendSportDataApplication {

	public static void main(String[] args) throws Exception {
		if (args.length > 0 && "print-agent".equals(args[0])) {
			PrintAgent.run(args);
			return;
		}
		var application = new SpringApplication(BackendSportDataApplication.class);
		application.addInitializers(new MySqlConnection());
		application.run(args);
	}

}
