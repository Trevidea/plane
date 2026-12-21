import { Document, Page, Text, View, pdf } from "@react-pdf/renderer";

export function reportPDF(title: string, subtitle: string, rows: string[][]) {
  return pdf(
    <Document title={title}>
      <Page size="A4" style={{ padding: 40, color: "#222b38", fontSize: 10 }}>
        <Text style={{ fontFamily: "Helvetica-Bold", fontSize: 20 }}>{title}</Text>
        <Text style={{ marginTop: 6, marginBottom: 16, color: "#52667e" }}>{subtitle}</Text>
        {rows.map(([section, name, value], index) => (
          <View
            key={index}
            wrap={false}
            style={{ flexDirection: "row", padding: 8, backgroundColor: index % 2 ? "#f3f6fa" : "#ffffff" }}
          >
            <Text style={{ width: "28%", color: "#426b96" }}>{section}</Text>
            <Text style={{ width: "45%" }}>{name}</Text>
            <Text style={{ width: "27%", textAlign: "right", fontFamily: "Helvetica-Bold" }}>{value}</Text>
          </View>
        ))}
      </Page>
    </Document>
  ).toBlob();
}
