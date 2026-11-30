FROM maven:3.9.16-eclipse-temurin-21 AS build
WORKDIR /build
COPY backend/backendSportData/backendSportData ./backend/backendSportData/backendSportData
COPY public ./public
RUN mvn --batch-mode -f backend/backendSportData/backendSportData/pom.xml package

FROM eclipse-temurin:21-jre
WORKDIR /app
COPY --from=build /build/backend/backendSportData/backendSportData/target/backendSportData-0.0.1-SNAPSHOT.jar /app/victorycup.jar
USER 10001
ENV JAVA_TOOL_OPTIONS="-Djava.awt.headless=true"
EXPOSE 10000
ENTRYPOINT ["java", "-jar", "/app/victorycup.jar"]
