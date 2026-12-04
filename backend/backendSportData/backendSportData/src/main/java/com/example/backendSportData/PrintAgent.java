package com.example.backendSportData;

import org.apache.pdfbox.Loader;
import org.apache.pdfbox.printing.PDFPageable;
import tools.jackson.databind.json.JsonMapper;

import javax.print.PrintService;
import javax.print.attribute.HashPrintRequestAttributeSet;
import javax.print.attribute.standard.MediaSizeName;
import javax.print.attribute.standard.OrientationRequested;
import javax.print.attribute.standard.Sides;
import java.awt.print.PrinterException;
import java.awt.print.PrinterJob;
import java.io.IOException;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.channels.FileChannel;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Duration;
import java.util.Arrays;
import java.util.List;

import static java.nio.file.StandardCopyOption.ATOMIC_MOVE;
import static java.nio.file.StandardCopyOption.REPLACE_EXISTING;
import static java.nio.file.StandardOpenOption.CREATE;
import static java.nio.file.StandardOpenOption.WRITE;

final class PrintAgent {
    private final HttpClient http = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(15)).build();
    private final JsonMapper json = new JsonMapper();
    private final URI server;
    private final String key;
    private final PrintService printer;
    private final Path journal;

    private PrintAgent(URI server, String key, PrintService printer, Path journal) {
        this.server = server;
        this.key = key;
        this.printer = printer;
        this.journal = journal;
    }

    static void run(String[] args) throws IOException, InterruptedException {
        if (Arrays.asList(args).contains("--list-printers")) {
            for (PrintService printer : PrinterJob.lookupPrintServices()) System.out.println(printer.getName());
            return;
        }
        URI server = URI.create(required("VICTORYCUP_API_URL"));
        if (!"https".equals(server.getScheme())) {
            if (!"http".equals(server.getScheme()) || !List.of("localhost", "127.0.0.1").contains(server.getHost())) {
                throw new IllegalArgumentException("Folosește URL-ul HTTPS al serviciului VictoryCup.");
            }
        }
        String targetPrinter = required("VICTORYCUP_PRINTER");
        PrintService printer = Arrays.stream(PrinterJob.lookupPrintServices())
            .filter(service -> service.getName().equals(targetPrinter)).findFirst()
            .orElseThrow(() -> new IllegalArgumentException("Imprimanta configurată nu a fost găsită."));
        Path directory = Path.of(System.getProperty("user.home"), ".victorycup-print");
        Files.createDirectories(directory);
        try (var channel = FileChannel.open(directory.resolve("agent.lock"), CREATE, WRITE); var lock = channel.tryLock()) {
            if (lock == null) throw new IllegalStateException("Agentul de printare rulează deja.");
            var agent = new PrintAgent(server, required("PRINT_AGENT_KEY"), printer, directory.resolve("complete.json"));
            System.out.println("Agentul VictoryCup verifică diplomele la fiecare minut.");
            while (!Thread.currentThread().isInterrupted()) {
                try { agent.poll(); }
                catch (IOException | PrinterException error) { System.err.println(error.getMessage()); }
                Thread.sleep(60_000);
            }
        }
    }

    private void poll() throws IOException, InterruptedException, PrinterException {
        acknowledge();
        while (true) {
            var response = request("POST", "/api/print/claim", null);
            if (response.statusCode() == 204) return;
            expect(response, 200);
            var claim = json.readValue(response.body(), Diplomas.Claim.class);
            String route = "/api/print/" + claim.id();
            var pdf = request("GET", route + "/pdf", claim);
            expect(pdf, 200);
            try (var document = Loader.loadPDF(pdf.body())) {
                var job = PrinterJob.getPrinterJob();
                job.setPrintService(printer);
                job.setJobName("VictoryCup " + claim.categoryId());
                job.setPageable(new PDFPageable(document));
                expect(request("POST", route + "/begin", claim), 204);
                var attributes = new HashPrintRequestAttributeSet();
                attributes.add(MediaSizeName.ISO_A4);
                attributes.add(OrientationRequested.LANDSCAPE);
                attributes.add(Sides.ONE_SIDED);
                try { job.print(attributes); }
                catch (PrinterException error) {
                    expect(request("POST", route + "/failed", claim), 204);
                    throw error;
                }
                var writing = journal.resolveSibling("complete.tmp");
                Files.write(writing, json.writeValueAsBytes(claim));
                Files.move(writing, journal, REPLACE_EXISTING, ATOMIC_MOVE);
                acknowledge();
                System.out.println("Trimis la imprimantă: " + claim.categoryId());
            }
        }
    }

    private void acknowledge() throws IOException, InterruptedException {
        if (!Files.exists(journal)) return;
        var claim = json.readValue(Files.readAllBytes(journal), Diplomas.Claim.class);
        var response = request("POST", "/api/print/" + claim.id() + "/complete", claim);
        if (response.statusCode() != 409) expect(response, 204);
        else System.err.println("Confirmarea a fost soluționată separat. Verifică starea în panoul operatorului.");
        Files.delete(journal);
    }

    private HttpResponse<byte[]> request(String method, String route, Diplomas.Claim claim) throws IOException, InterruptedException {
        var request = HttpRequest.newBuilder(server.resolve(route)).timeout(Duration.ofSeconds(30))
            .header("Authorization", "Bearer " + key).method(method, HttpRequest.BodyPublishers.noBody());
        if (claim != null) request.header("X-Print-Claim", claim.token().toString());
        return http.send(request.build(), HttpResponse.BodyHandlers.ofByteArray());
    }

    private static void expect(HttpResponse<byte[]> response, int code) throws IOException {
        if (response.statusCode() != code) throw new IOException("API printare: HTTP " + response.statusCode());
    }

    private static String required(String key) {
        String value = System.getenv(key);
        if (value == null || value.isBlank()) throw new IllegalArgumentException("Configurează " + key + ".");
        return value;
    }
}
